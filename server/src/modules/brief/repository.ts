import { eq } from 'drizzle-orm';
import type { PrBrief } from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import { prBrief } from '../../db/schema.js';

/** The only writer of the `pr_brief` table: one row per pull request. */
export class BriefRepository {
  constructor(private db: DbExecutor) {}

  /** The stored JSON as it is; the service parses it (EC-18). Null when none is stored. */
  async get(prId: string): Promise<unknown | null> {
    const [row] = await this.db.select({ json: prBrief.json }).from(prBrief).where(eq(prBrief.prId, prId));
    return row ? row.json : null;
  }

  /** Insert the brief, or replace the pull request's row. */
  async upsert(prId: string, brief: PrBrief): Promise<void> {
    await this.db
      .insert(prBrief)
      .values({ prId, json: brief })
      .onConflictDoUpdate({ target: prBrief.prId, set: { json: brief } });
  }
}
