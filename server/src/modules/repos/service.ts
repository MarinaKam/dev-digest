import type { Container } from '../../platform/container.js';
import { type Repo } from '@devdigest/shared';
import { NotFoundError } from '../../platform/errors.js';
import type { RepoRepository } from './repository.js';
import type { RepoRecord } from './types.js';
import { stripUrlCredentials } from '../../platform/redact.js';
import { parseRepoUrl, shouldRetryCloneOnAccess, toRepoDto } from './helpers.js';
import { ACCESS_RESTORED_TRIGGER, CLONE_JOB_KIND, CLONE_DEPTH } from './constants.js';
import { INDEX_JOB_KIND, REFRESH_JOB_KIND } from '../_shared/job-kinds.js';

/**
 * F1 — repos service. Business logic for the Repositories feature:
 *   - add / list / refresh / remove
 *   - the asynchronous `clone` job (real `git clone` via the GitClient adapter)
 *
 * No HTTP and no raw SQL live here — persistence goes through RepoRepository,
 * pure transforms through helpers.ts, literals through constants.ts.
 */

/** Payload enqueued for (and consumed by) the `clone` job. */
export interface CloneJobPayload {
  repoId: string;
  owner: string;
  name: string;
  url: string;
  /** Set when the system, not the user, enqueued the clone (spec 005, rule 12). */
  trigger?: typeof ACCESS_RESTORED_TRIGGER;
}

export class RepoService {
  private repo: RepoRepository;
  /**
   * Repos whose automatic clone retry is being decided right now. The check
   * and the enqueue are two statements; this keeps concurrent PR-list reads
   * of one repo from both enqueuing. One API instance is assumed (server
   * CLAUDE.md), and `container.repos` is the one instance that runs it.
   */
  private retryingClone = new Set<string>();

  constructor(private container: Container) {
    this.repo = container.reposRepo;
  }

  /**
   * Register the `clone` job handler once. Clones via the GitClient adapter,
   * which authenticates with the stored GitHub PAT itself (so private repos
   * work) without putting it into the URL, then persists the resulting path +
   * last_polled_at.
   */
  registerCloneJobHandler(): void {
    this.container.jobs.register(CLONE_JOB_KIND, async (payload) => {
      await this.runCloneJob(payload as CloneJobPayload);
    });
  }

  async runCloneJob(payload: CloneJobPayload): Promise<void> {
    const { repoId, owner, name, url } = payload;
    const { path } = await this.container.git.clone({ owner, name }, url, {
      depth: CLONE_DEPTH,
    });
    await this.repo.updateClonePath(repoId, path);

    // T2.2 — kick off the indexer in the background. ENQUEUE (not call) so the
    // clone job closes immediately and the (heavier) index runs as its own
    // job under JobRunner's timeout/retry. If the handler isn't registered
    // (e.g. repo-intel disabled at module wiring), enqueue() throws — log and
    // continue so the clone result is preserved either way.
    const workspaceId = await this.repo.workspaceIdFor(repoId);
    if (workspaceId) {
      try {
        await this.container.jobs.enqueue(workspaceId, INDEX_JOB_KIND, {
          repoId,
          owner,
          name,
        });
      } catch {
        // No handler registered or transient enqueue failure — clone has
        // already succeeded, so we don't fail the job for an index-followup
        // miss. The user can hit POST /repos/:id/reindex to retry.
      }
    }
  }

  /**
   * Add a repo: parse the URL, dedupe within the workspace, persist, and enqueue
   * the real clone (non-blocking). `created` is false when the repo already
   * existed (the caller returns 200 instead of 201).
   */
  async add(
    workspaceId: string,
    userId: string,
    url: string,
  ): Promise<{ repo: Repo; created: boolean }> {
    const { owner, name } = parseRepoUrl(url);
    const fullName = `${owner}/${name}`;

    const existing = await this.repo.findByFullName(workspaceId, fullName);
    if (existing) return { repo: await this.withAccessState(workspaceId, existing), created: false };

    const row = await this.repo.insert({ workspaceId, owner, name, fullName, createdBy: userId });
    await this.container.jobs.enqueue(workspaceId, CLONE_JOB_KIND, {
      repoId: row.id,
      owner,
      name,
      // The payload is stored in `jobs`: a pasted URL keeps no credentials.
      url: stripUrlCredentials(url),
    } satisfies CloneJobPayload);

    return { repo: await this.withAccessState(workspaceId, row), created: true };
  }

  async list(workspaceId: string): Promise<Repo[]> {
    const [rows, cloneJobs] = await Promise.all([
      this.repo.list(workspaceId),
      this.latestCloneJobs(workspaceId),
    ]);
    return rows.map((row) => toRepoDto(row, cloneJobs.get(row.id)));
  }

  /** Spec 005: the DTO of one repo with its clone state and access problem. */
  private async withAccessState(workspaceId: string, row: RepoRecord): Promise<Repo> {
    const cloneJobs = await this.latestCloneJobs(workspaceId);
    return toRepoDto(row, cloneJobs.get(row.id));
  }

  private async latestCloneJobs(workspaceId: string) {
    const jobs = await this.container.jobsRepo.latestByRepo(workspaceId, CLONE_JOB_KIND);
    return new Map(jobs.map(({ repoId, ...job }) => [repoId, job]));
  }

  /** Re-fetch the clone for an existing repo (enqueues a fresh `clone` job). */
  async refresh(workspaceId: string, id: string): Promise<{ status: 'refreshing' }> {
    const repo = await this.repo.getById(workspaceId, id);
    if (!repo) throw new NotFoundError('Repo not found');
    await this.enqueueClone(workspaceId, repo);
    // T2.2 — also enqueue an incremental refresh. The two queue positions are
    // independent (p-queue doesn't FIFO across kinds), but `runIncremental` is
    // a no-op when `currentHead === lastIndexedSha`, so ordering is safe: if
    // refresh fires before the new clone settles, it cheaply exits; if after,
    // it picks up the new HEAD.
    try {
      await this.container.jobs.enqueue(workspaceId, REFRESH_JOB_KIND, {
        repoId: repo.id,
        owner: repo.owner,
        name: repo.name,
      });
    } catch {
      // No handler / transient enqueue failure — refresh button is best-effort.
    }
    return { status: 'refreshing' };
  }

  /**
   * Spec 005, rule 12: a GitHub call for the repo has just worked. When its
   * latest clone job (a first clone or a re-fetch) failed for an access reason,
   * that failure is stale: enqueue the clone once, the way Retry does. Returns whether it
   * enqueued. At most one automatic retry per failure (the retry carries
   * `trigger`, and a failed retry is not retried again); none while a clone is
   * queued or running.
   */
  async retryCloneIfAccessRestored(workspaceId: string, repoId: string): Promise<boolean> {
    if (this.retryingClone.has(repoId)) return false;
    this.retryingClone.add(repoId);
    try {
      const repo = await this.repo.getById(workspaceId, repoId);
      if (!repo) return false;
      const job = (await this.latestCloneJobs(workspaceId)).get(repoId);
      if (!shouldRetryCloneOnAccess(job)) return false;
      await this.enqueueClone(workspaceId, repo, ACCESS_RESTORED_TRIGGER);
      return true;
    } finally {
      this.retryingClone.delete(repoId);
    }
  }

  private async enqueueClone(
    workspaceId: string,
    repo: RepoRecord,
    trigger?: CloneJobPayload['trigger'],
  ): Promise<void> {
    await this.container.jobs.enqueue(workspaceId, CLONE_JOB_KIND, {
      repoId: repo.id,
      owner: repo.owner,
      name: repo.name,
      url: `https://github.com/${repo.fullName}.git`,
      ...(trigger ? { trigger } : {}),
    } satisfies CloneJobPayload);
  }

  async remove(workspaceId: string, id: string): Promise<void> {
    const ok = await this.repo.remove(workspaceId, id);
    if (!ok) throw new NotFoundError('Repo not found');
  }
}
