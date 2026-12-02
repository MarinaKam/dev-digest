import { and, asc, eq, inArray, ne, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { PRIOR_PRS_LIMIT } from './constants.js';
import type { BlastPullRef, PriorPull } from './types.js';

/**
 * Read model for the blast radius screen. It reads `pull_requests` and
 * `pr_files` and writes nothing.
 */
export class BlastRepository {
  constructor(private db: DbExecutor) {}

  /** The pull request, only when it belongs to the workspace. */
  async findPull(workspaceId: string, prId: string): Promise<BlastPullRef | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id, repoId: t.pullRequests.repoId, number: t.pullRequests.number })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** Changed file paths of the PR; `pr_files` has no workspace column, so the PR row scopes it. */
  async listChangedPaths(workspaceId: string, prId: string): Promise<string[]> {
    const rows = await this.db
      .select({ path: t.prFiles.path })
      .from(t.prFiles)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prFiles.prId))
      .where(and(eq(t.prFiles.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)))
      .orderBy(asc(t.prFiles.path));
    return rows.map((row) => row.path);
  }

  /**
   * Other pull requests of the same repo that touched any of `paths`, newest
   * first, with the paths they share (D5). Scoped by workspace and repo.
   */
  async listPriorPulls(
    workspaceId: string,
    pull: BlastPullRef,
    paths: string[],
  ): Promise<PriorPull[]> {
    if (paths.length === 0) return [];
    const recency = sql`coalesce(${t.pullRequests.updatedAt}, ${t.pullRequests.openedAt})`;
    return this.db
      .select({
        number: t.pullRequests.number,
        title: t.pullRequests.title,
        author: t.pullRequests.author,
        updatedAt: t.pullRequests.updatedAt,
        openedAt: t.pullRequests.openedAt,
        overlap: sql<string[]>`array_agg(distinct ${t.prFiles.path} order by ${t.prFiles.path})`,
      })
      .from(t.pullRequests)
      .innerJoin(t.prFiles, eq(t.prFiles.prId, t.pullRequests.id))
      .where(
        and(
          eq(t.pullRequests.workspaceId, workspaceId),
          eq(t.pullRequests.repoId, pull.repoId),
          ne(t.pullRequests.id, pull.id),
          inArray(t.prFiles.path, paths),
        ),
      )
      .groupBy(t.pullRequests.id)
      .orderBy(sql`${recency} desc nulls last`, sql`${t.pullRequests.number} desc`)
      .limit(PRIOR_PRS_LIMIT);
  }
}
