import type { Repo, RepoAccessCode, RepoAccessProblem, RepoCloneStatus } from '@devdigest/shared';
import { AppError } from '../../platform/errors.js';
import { classifyGitError, pickAccessProblem } from '../_shared/repo-access.js';
import { ACCESS_RESTORED_TRIGGER, GITHUB_URL_REGEX } from './constants.js';
import type { CloneAttempt, RepoRecord } from './types.js';

/**
 * F1 — repos pure helpers (extracted from routes.ts; no behaviour change).
 * Pure functions only — no I/O, no DB, no container.
 */

/** Parse `owner`/`name` from a GitHub URL (https or ssh form). */
export function parseRepoUrl(url: string): { owner: string; name: string } {
  // https://github.com/owner/repo(.git)  |  git@github.com:owner/repo.git
  const match = url.match(GITHUB_URL_REGEX);
  if (!match?.[1] || !match[2]) {
    throw new AppError('invalid_repo_url', `Could not parse owner/repo from '${url}'`, 400);
  }
  return { owner: match[1], name: match[2] };
}

const CLONE_STATUS: Record<CloneAttempt['status'], RepoCloneStatus> = {
  queued: 'pending',
  running: 'cloning',
  done: 'ready',
  failed: 'failed',
};

/** Spec 005, rule 7: the clone state from the latest clone job. */
export function cloneStatusOf(
  job: CloneAttempt | undefined,
  clonePath: string | null,
): RepoCloneStatus {
  if (job) return CLONE_STATUS[job.status];
  return clonePath ? 'ready' : 'none';
}

/** Clone failures that a working GitHub call proves are over (spec 005, rule 12). */
const ACCESS_CODES: ReadonlySet<RepoAccessCode> = new Set(['no_access', 'not_found', 'auth_failed']);

/**
 * Spec 005, rule 12: retry the clone after a GitHub call for the repo worked?
 * Only for a repo with no clone whose latest clone job failed with an access
 * code, and not when that job was itself the automatic retry. A queued or
 * running job, a network or unknown failure, or no job at all: no.
 */
export function shouldRetryCloneOnAccess(
  row: Pick<RepoRecord, 'clonePath'>,
  job: CloneAttempt | undefined,
): boolean {
  if (row.clonePath || job?.status !== 'failed') return false;
  if (job.trigger === ACCESS_RESTORED_TRIGGER) return false;
  return ACCESS_CODES.has(classifyGitError(job.error));
}

/** Spec 005, rules 1-6: one problem from the clone job and the stored PR-sync outcome. */
export function accessProblemOf(
  row: RepoRecord,
  job: CloneAttempt | undefined,
): RepoAccessProblem | null {
  const clone: RepoAccessProblem | null =
    job?.status === 'failed'
      ? { code: classifyGitError(job.error), source: 'clone', at: job.at.toISOString() }
      : null;
  const sync: RepoAccessProblem | null =
    row.syncProblem && row.syncProblemAt
      ? { code: row.syncProblem, source: 'pr_sync', at: row.syncProblemAt.toISOString() }
      : null;
  return pickAccessProblem(clone, sync);
}

/** Map a stored repo and its latest clone job to the API `Repo` DTO. */
export function toRepoDto(row: RepoRecord, cloneJob?: CloneAttempt): Repo {
  return {
    id: row.id,
    workspace_id: row.workspaceId,
    owner: row.owner,
    name: row.name,
    full_name: row.fullName,
    default_branch: row.defaultBranch,
    clone_path: row.clonePath,
    last_polled_at: row.lastPolledAt?.toISOString() ?? null,
    created_by: row.createdBy,
    clone_status: cloneStatusOf(cloneJob, row.clonePath),
    access_problem: accessProblemOf(row, cloneJob),
  };
}
