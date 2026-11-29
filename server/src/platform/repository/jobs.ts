import { and, desc, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { JobStore, LatestRepoJob } from '../jobs.js';

/** The `jobs` table: one row per enqueued job, mirroring its progress. */
export class JobsRepository implements JobStore {
  constructor(private db: DbExecutor) {}

  async insertQueued(workspaceId: string, kind: string, payload: unknown): Promise<string> {
    const [row] = await this.db
      .insert(t.jobs)
      .values({ workspaceId, kind, payload: payload as object, status: 'queued' })
      .returning({ id: t.jobs.id });
    if (!row) throw new Error('Job insert returned no row');
    return row.id;
  }

  async markRunning(jobId: string): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ status: 'running', startedAt: new Date() })
      .where(eq(t.jobs.id, jobId));
  }

  async setAttempts(jobId: string, attempts: number): Promise<void> {
    await this.db.update(t.jobs).set({ attempts }).where(eq(t.jobs.id, jobId));
  }

  async markDone(jobId: string): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ status: 'done', finishedAt: new Date() })
      .where(eq(t.jobs.id, jobId));
  }

  async markFailed(jobId: string, error: string): Promise<void> {
    await this.db
      .update(t.jobs)
      .set({ status: 'failed', finishedAt: new Date(), error })
      .where(eq(t.jobs.id, jobId));
  }

  /**
   * The latest job of one kind for each repo of a workspace, keyed by the
   * payload's `repoId` (spec 005: the clone state of a repo). One query for
   * the whole list.
   */
  async latestByRepo(workspaceId: string, kind: string): Promise<LatestRepoJob[]> {
    const repoId = sql<string>`${t.jobs.payload}->>'repoId'`;
    const trigger = sql<string | null>`${t.jobs.payload}->>'trigger'`;
    const rows = await this.db
      .selectDistinctOn([repoId], {
        repoId,
        status: t.jobs.status,
        error: t.jobs.error,
        scheduledAt: t.jobs.scheduledAt,
        finishedAt: t.jobs.finishedAt,
        trigger,
      })
      .from(t.jobs)
      .where(and(eq(t.jobs.workspaceId, workspaceId), eq(t.jobs.kind, kind)))
      // `nulls last` matches the index (jobs_ws_kind_repo_scheduled_idx); scheduled_at is never null.
      .orderBy(repoId, sql`${t.jobs.scheduledAt} desc nulls last`, desc(t.jobs.id));
    return rows
      .filter((row) => typeof row.repoId === 'string')
      .map((row) => ({
        repoId: row.repoId,
        status: row.status,
        error: row.error,
        at: row.finishedAt ?? row.scheduledAt,
        trigger: row.trigger,
      }));
  }
}
