import { and, asc, desc, eq, sql } from 'drizzle-orm';
import type { DbExecutor } from '../../../db/client.js';
import * as t from '../../../db/schema.js';
import type { AgentColumn, MultiAgentEstimate, MultiAgentRunLatest } from '@devdigest/shared';
import type { ReviewAgent } from '../types.js';
import { findingRowToDto } from '../helpers.js';

export async function createMultiRun(db: DbExecutor, workspaceId: string, prId: string, agents: ReviewAgent[]) {
  return db.transaction(async (tx) => {
    const [parent] = await tx.insert(t.multiAgentRuns).values({ workspaceId, prId }).returning({ id: t.multiAgentRuns.id });
    if (!parent) throw new Error('Multi-run insert returned no row');
    const runIds: string[] = [];
    for (const agent of agents) {
      const [child] = await tx.insert(t.agentRuns).values({
        workspaceId, prId, multiRunId: parent.id, agentId: agent.id,
        provider: agent.provider, model: agent.model, status: 'running', source: 'local',
      }).returning({ id: t.agentRuns.id });
      if (!child) throw new Error('Agent run insert returned no row');
      runIds.push(child.id);
    }
    return { id: parent.id, runIds };
  });
}

export async function latestMultiRun(db: DbExecutor, workspaceId: string, prId?: string): Promise<MultiAgentRunLatest> {
  const [row] = await db.select({ id: t.multiAgentRuns.id, pr_id: t.multiAgentRuns.prId, pr_number: t.pullRequests.number })
    .from(t.multiAgentRuns).innerJoin(t.pullRequests, and(eq(t.pullRequests.id, t.multiAgentRuns.prId), eq(t.pullRequests.workspaceId, workspaceId)))
    .where(and(eq(t.multiAgentRuns.workspaceId, workspaceId), prId ? eq(t.multiAgentRuns.prId, prId) : undefined))
    .orderBy(desc(t.multiAgentRuns.ranAt), desc(t.multiAgentRuns.id)).limit(1);
  return row ?? null;
}

export async function readMultiRun(db: DbExecutor, workspaceId: string, prId: string, id: string) {
  const [parent] = await db.select({ id: t.multiAgentRuns.id, ranAt: t.multiAgentRuns.ranAt })
    .from(t.multiAgentRuns).where(and(eq(t.multiAgentRuns.id, id), eq(t.multiAgentRuns.workspaceId, workspaceId), eq(t.multiAgentRuns.prId, prId)));
  if (!parent) return undefined;
  // One joined snapshot: outcomes and their originals cannot come from different reads.
  const rows = await db.select({ run: t.agentRuns, name: t.agents.name, review: t.reviews, finding: t.findings })
    .from(t.agentRuns)
    .leftJoin(t.agents, and(eq(t.agents.id, t.agentRuns.agentId), eq(t.agents.workspaceId, workspaceId)))
    .leftJoin(t.reviews, and(eq(t.reviews.runId, t.agentRuns.id), eq(t.reviews.workspaceId, workspaceId), eq(t.reviews.prId, prId), eq(t.reviews.kind, 'review')))
    .leftJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
    .where(and(eq(t.agentRuns.multiRunId, id), eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.prId, prId)))
    .orderBy(asc(t.agentRuns.ranAt), asc(t.agentRuns.id), asc(t.findings.id));
  const columns = new Map<string, AgentColumn>();
  for (const { run, name, review, finding } of rows) {
    let column = columns.get(run.id);
    if (!column) {
      column = {
        run_id: run.id, agent_id: run.agentId, agent_name: name ?? 'Unavailable agent',
        provider: run.provider, model: run.model, status: run.status, error: run.error,
        review_id: review?.id ?? null, verdict: review?.verdict ?? null, score: run.score,
        summary: review?.summary ?? null, duration_ms: run.durationMs, cost_usd: run.costUsd, findings: [],
      };
      columns.set(run.id, column);
    }
    if (finding) column.findings.push(findingRowToDto(finding));
  }
  return { id: parent.id, ran_at: parent.ranAt.toISOString(), columns: [...columns.values()] };
}

export async function multiRunEstimates(db: DbExecutor, workspaceId: string): Promise<MultiAgentEstimate[]> {
  return db.select({
    agent_id: t.agents.id,
    est_duration_ms: sql<number | null>`avg(${t.agentRuns.durationMs})::float8`,
    est_cost_usd: sql<number | null>`avg(${t.agentRuns.costUsd})::float8`,
    has_history: sql<boolean>`count(${t.agentRuns.id}) > 0`,
  }).from(t.agents).leftJoin(t.agentRuns, and(
    eq(t.agentRuns.agentId, t.agents.id), eq(t.agentRuns.workspaceId, workspaceId),
    eq(t.agentRuns.provider, t.agents.provider), eq(t.agentRuns.model, t.agents.model),
    eq(t.agentRuns.status, 'done'), eq(t.agentRuns.source, 'local'),
  )).where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.enabled, true))).groupBy(t.agents.id);
}
