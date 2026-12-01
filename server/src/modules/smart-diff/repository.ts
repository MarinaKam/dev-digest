import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { FindingLine, SmartDiffPullRef, SmartDiffSourceFile } from './types.js';

/**
 * Read model for the Smart Diff screen. It reads `pull_requests`, `pr_files`,
 * `reviews` and `findings` and writes nothing.
 */
export class SmartDiffRepository {
  constructor(private db: DbExecutor) {}

  /** The pull request, only when it belongs to the workspace. */
  async findPull(workspaceId: string, prId: string): Promise<SmartDiffPullRef | undefined> {
    const [row] = await this.db
      .select({ id: t.pullRequests.id })
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.workspaceId, workspaceId), eq(t.pullRequests.id, prId)));
    return row;
  }

  /** Changed files of the PR; `pr_files` has no workspace column, so the PR row scopes it. */
  async listFiles(workspaceId: string, prId: string): Promise<SmartDiffSourceFile[]> {
    return this.db
      .select({
        path: t.prFiles.path,
        additions: t.prFiles.additions,
        deletions: t.prFiles.deletions,
      })
      .from(t.prFiles)
      .innerJoin(t.pullRequests, eq(t.pullRequests.id, t.prFiles.prId))
      .where(and(eq(t.prFiles.prId, prId), eq(t.pullRequests.workspaceId, workspaceId)))
      .orderBy(asc(t.prFiles.path));
  }

  /**
   * Distinct (file, line) of the current findings: those of each agent's latest
   * review of the PR in this workspace, not dismissed. A NULL agent id forms one
   * group, as on the client and in the PR list.
   */
  async listFindingLines(workspaceId: string, prId: string): Promise<FindingLine[]> {
    const latestReviews = this.db
      .selectDistinctOn([t.reviews.agentId], { id: t.reviews.id })
      .from(t.reviews)
      .where(
        and(
          eq(t.reviews.workspaceId, workspaceId),
          eq(t.reviews.prId, prId),
          eq(t.reviews.kind, 'review'),
        ),
      )
      .orderBy(t.reviews.agentId, desc(t.reviews.createdAt), desc(t.reviews.id));

    return this.db
      .selectDistinct({ file: t.findings.file, startLine: t.findings.startLine })
      .from(t.findings)
      .where(and(inArray(t.findings.reviewId, latestReviews), isNull(t.findings.dismissedAt)));
  }
}
