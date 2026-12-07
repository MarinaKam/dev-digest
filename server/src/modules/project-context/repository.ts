import { sql } from 'drizzle-orm';
import type { DbExecutor } from '../../db/client.js';

/**
 * Read model of the Project Context screen. Writes nothing. It reads
 * `agents.context_paths`, which the agents module owns.
 */
export class ProjectContextRepository {
  constructor(private db: DbExecutor) {}

  /** Path -> number of agents of the workspace that hold it in their own list. Skills are not counted. */
  async usedByAgents(workspaceId: string): Promise<Map<string, number>> {
    const rows = (await this.db.execute(sql`
      SELECT p AS path, count(*)::int AS count
      FROM agents, unnest(context_paths) AS p
      WHERE workspace_id = ${workspaceId}
      GROUP BY p
    `)) as unknown as { path: string; count: number }[];
    return new Map(rows.map((row) => [row.path, row.count]));
  }
}
