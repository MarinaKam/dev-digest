import { sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import type { PerformancePeriodQuery, PerformanceRun, PerformanceRuns, PerfCostSegment } from '@devdigest/shared';
import { HISTORY_PAGE_SIZE, TREND_LIMIT } from './constants.js';
import type { AgentIdentity, FindingAggregate, PerformanceSnapshot, RunAggregate, TrendAggregate } from './types.js';

/** Read model only. Every statement shares the same read-only repeatable-read snapshot. */
export class AgentPerformanceRepository {
  constructor(private readonly db: Db) {}

  private population(workspaceId: string, period: PerformancePeriodQuery, agentId?: string) {
    return sql`with population as (
      select r.*, a.id as identity_id,
        case when r.status = 'done' and r.cost_usd >= 0 and r.cost_usd < 'Infinity'::float8
          then r.cost_usd end as counted_cost,
        case when r.status = 'done' and r.duration_ms >= 0 then r.duration_ms end as counted_duration
      from agent_runs r left join agents a on a.id = r.agent_id and a.workspace_id = ${workspaceId}
      where r.workspace_id = ${workspaceId} and r.ran_at >= ${period.from}::timestamptz
        and r.ran_at < ${period.to}::timestamptz
        ${agentId ? sql`and a.id = ${agentId}` : sql``}
    )`;
  }

  async aggregate(workspaceId: string, period: PerformancePeriodQuery, agentId?: string): Promise<PerformanceSnapshot> {
    return this.db.transaction(async (tx) => {
      const agents = await tx.execute<AgentIdentity & Record<string, unknown>>(sql`
        select id, name, provider, model from agents where workspace_id = ${workspaceId}
        ${agentId ? sql`and id = ${agentId}` : sql``} order by id`);
      const population = this.population(workspaceId, period, agentId);
      const runs = await tx.execute<RunAggregate & Record<string, unknown>>(sql`${population}
        select identity_id as "agentId", count(*)::int as runs,
          count(counted_cost)::int as "costRuns", count(counted_duration)::int as "durationRuns",
          count(*) filter(where source = 'local')::int as "localRuns",
          count(*) filter(where source = 'ci')::int as "ciRuns",
          count(*) filter(where source = 'local' and status = 'done')::int as "completedLocalRuns",
          sum(counted_cost) as "totalCost", avg(counted_cost) as "avgCost", avg(counted_duration)::float8 as "avgDuration",
          to_char(max(ran_at) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as "lastRun"
        from population group by identity_id`);
      // Preaggregate findings independently: their multiplicity never changes costs or run counts.
      const findings = await tx.execute<FindingAggregate & Record<string, unknown>>(sql`${population}, details as (
        select r.identity_id, f.* from population r
        join reviews v on v.run_id = r.id and v.workspace_id = ${workspaceId} and v.kind = 'review'
          and v.agent_id is not distinct from r.agent_id
        join pull_requests p on p.id = v.pr_id and p.workspace_id = ${workspaceId}
        join repos repo on repo.id = p.repo_id and repo.workspace_id = ${workspaceId}
        join findings f on f.review_id = v.id
        where r.status = 'done' and r.source = 'local'
      ) select identity_id as "agentId", count(*)::int as total,
        count(*) filter(where accepted_at is not null and dismissed_at is null)::int as accepted,
        count(*) filter(where dismissed_at is not null and accepted_at is null)::int as dismissed,
        count(*) filter(where accepted_at is null and dismissed_at is null)::int as pending,
        count(*) filter(where accepted_at is not null and dismissed_at is not null)::int as invalid,
        jsonb_build_object(
          'CRITICAL', count(*) filter(where severity = 'CRITICAL'),
          'WARNING', count(*) filter(where severity = 'WARNING'),
          'SUGGESTION', count(*) filter(where severity = 'SUGGESTION'),
          'Other', count(*) filter(where severity not in ('CRITICAL', 'WARNING', 'SUGGESTION'))) as severity,
        jsonb_build_object(
          'bug', count(*) filter(where category = 'bug'), 'security', count(*) filter(where category = 'security'),
          'perf', count(*) filter(where category = 'perf'), 'style', count(*) filter(where category = 'style'),
          'test', count(*) filter(where category = 'test'),
          'Other', count(*) filter(where category not in ('bug', 'security', 'perf', 'style', 'test'))) as category
        from details group by identity_id`);
      const trends = await tx.execute<TrendAggregate & Record<string, unknown>>(sql`${population}, ranked as (
        select *, row_number() over(partition by identity_id order by ran_at desc, id desc) as position
        from population where status = 'done' and findings_count is not null
      ) select identity_id as "agentId", jsonb_agg(jsonb_build_object(
          'label', to_char(ran_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),
          'value', findings_count) order by ran_at, id) as points
        from ranked where position <= ${TREND_LIMIT} group by identity_id`);
      const models = await tx.execute<PerfCostSegment & Record<string, unknown>>(sql`${population}
        select jsonb_build_array(provider, model)::text as key,
          coalesce(provider, 'Unknown provider') || ' / ' || coalesce(model, 'Unknown model') as label,
          sum(counted_cost) as value from population where counted_cost is not null
        group by provider, model order by provider nulls last, model nulls last`);
      return { agents: [...agents], runs: [...runs], findings: [...findings], trends: [...trends], models: [...models] };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }

  async history(workspaceId: string, agentId: string, period: PerformancePeriodQuery, page: number): Promise<PerformanceRuns | null> {
    return this.db.transaction(async (tx) => {
      const agent = await tx.execute(sql`select id from agents where id = ${agentId} and workspace_id = ${workspaceId}`);
      if (!agent.length) return null;
      const population = this.population(workspaceId, period, agentId);
      const totals = await tx.execute<{ total: number }>(sql`${population} select count(*)::int as total from population`);
      const items = await tx.execute<PerformanceRun & Record<string, unknown>>(sql`${population}
        select r.id as run_id, to_char(r.ran_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ran_at,
          r.status, r.source, p.id as pr_id, p.repo_id,
          coalesce(p.number, c.pr_number) as pr_number, r.tokens_in, r.tokens_out,
          r.counted_cost as cost_usd, r.findings_count,
          (r.source = 'local' and exists(select 1 from run_traces t where t.run_id = r.id)) as trace_available
        from population r
        left join (select p.* from pull_requests p join repos repo on repo.id = p.repo_id
          and repo.workspace_id = ${workspaceId} where p.workspace_id = ${workspaceId}) p on p.id = r.pr_id
        left join ci_run_metadata c on c.run_id = r.id and c.workspace_id = ${workspaceId} and r.source = 'ci'
        order by r.ran_at desc, r.id desc limit ${HISTORY_PAGE_SIZE} offset ${(page - 1) * HISTORY_PAGE_SIZE}`);
      return { period: { ...period, timezone: 'UTC' }, total: totals[0]?.total ?? 0, page, page_size: HISTORY_PAGE_SIZE, items: [...items] };
    }, { isolationLevel: 'repeatable read', accessMode: 'read only' });
  }
}
