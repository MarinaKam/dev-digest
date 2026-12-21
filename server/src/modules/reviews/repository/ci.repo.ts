import { and, eq } from 'drizzle-orm';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import { NotFoundError } from '../../../platform/errors.js';

export interface NewCiAgentRun {
  workspaceId: string;
  agentId: string;
  ranAt: Date;
  durationMs: number | null;
  costUsd: number | null;
  findingsCount: number;
  blockers: number;
}

/** The reviews owner remains the only writer of agent_runs. */
export async function createCiAgentRun(db: DbExecutor, input: NewCiAgentRun): Promise<string> {
  const [agent] = await db.select({ id: t.agents.id }).from(t.agents).where(and(eq(t.agents.id, input.agentId), eq(t.agents.workspaceId, input.workspaceId)));
  if (!agent) throw new NotFoundError('Agent not found');
  const [row] = await db.insert(t.agentRuns).values({ ...input, source: 'ci', status: 'done' }).returning({ id: t.agentRuns.id });
  if (!row) throw new Error('CI run insert returned no row');
  return row.id;
}
