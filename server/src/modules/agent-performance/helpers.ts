import type { AgentPerf, PerformancePeriodQuery } from '@devdigest/shared';
import { COST_BASIS } from './constants.js';
import type { PerformanceRowWithTrend, PerformanceSnapshot } from './types.js';

export function performanceRows(snapshot: PerformanceSnapshot, period: PerformancePeriodQuery): PerformanceRowWithTrend[] {
  const runs = new Map(snapshot.runs.map((r) => [r.agentId, r]));
  const findings = new Map(snapshot.findings.map((f) => [f.agentId, f]));
  const trends = new Map(snapshot.trends.map((t) => [t.agentId, t.points]));
  const identities = snapshot.agents.map((a) => ({ ...a, id: a.id as string | null }));
  if (runs.has(null)) identities.push({ id: null, name: 'Deleted / unknown agent', provider: null, model: null });
  return identities.map((agent) => {
    const r = runs.get(agent.id);
    const f = findings.get(agent.id);
    const accepted = f?.accepted ?? 0;
    const dismissed = f?.dismissed ?? 0;
    const decisions = accepted + dismissed;
    const points = trends.get(agent.id) ?? [];
    return { points, row: {
      agent_id: agent.id, agent_name: agent.name, provider: agent.provider, model: agent.model,
      period: { ...period, timezone: 'UTC' }, cost_basis: COST_BASIS,
      runs: r?.runs ?? 0, findings_total: f?.total ?? 0, accepted, dismissed, decisions,
      pending: f?.pending ?? 0, invalid_decisions: f?.invalid ?? 0,
      accept_rate: decisions ? accepted / decisions : null,
      dismiss_rate: decisions ? dismissed / decisions : null,
      avg_findings_per_run: r?.completedLocalRuns ? (f?.total ?? 0) / r.completedLocalRuns : null,
      total_cost_usd: r?.totalCost ?? null, avg_cost_usd: r?.avgCost ?? null,
      avg_latency_ms: r?.avgDuration ?? null, last_run_at: r?.lastRun ?? null,
      coverage: {
        cost_runs: r?.costRuns ?? 0, missing_cost_runs: (r?.runs ?? 0) - (r?.costRuns ?? 0),
        duration_runs: r?.durationRuns ?? 0, local_runs: r?.localRuns ?? 0, ci_runs: r?.ciRuns ?? 0,
      },
      findings_by_severity: f?.severity ?? { CRITICAL: 0, WARNING: 0, SUGGESTION: 0, Other: 0 },
      findings_by_category: f?.category ?? { bug: 0, security: 0, perf: 0, style: 0, test: 0, Other: 0 },
      trend: points.map((p) => p.value),
    } };
  });
}

export function performanceDashboard(snapshot: PerformanceSnapshot, period: PerformancePeriodQuery): AgentPerf {
  const agents = performanceRows(snapshot, period).map(({ row }) => row);
  const sum = (key: 'runs' | 'accepted' | 'dismissed' | 'pending' | 'decisions' | 'invalid_decisions' | 'findings_total') =>
    agents.reduce((n, a) => n + a[key], 0);
  const coverage: AgentPerf['summary']['coverage'] = { cost_runs: 0, missing_cost_runs: 0, duration_runs: 0, local_runs: 0, ci_runs: 0 };
  for (const agent of agents) {
    for (const key of Object.keys(coverage) as (keyof typeof coverage)[]) coverage[key] += agent.coverage[key];
  }
  const mostActive = agents.filter((a) => a.agent_id !== null && a.runs > 0)
    .sort((a, b) => b.runs - a.runs || (a.agent_id ?? '').localeCompare(b.agent_id ?? ''))[0];
  const costByAgent = agents.filter((a) => a.total_cost_usd !== null).map((a) => ({
    key: a.agent_id ?? 'orphan', label: a.agent_name, value: a.total_cost_usd ?? 0,
  }));
  return {
    period: { ...period, timezone: 'UTC' }, cost_basis: COST_BASIS, agents,
    summary: {
      runs: sum('runs'), accepted: sum('accepted'), dismissed: sum('dismissed'), pending: sum('pending'),
      decisions: sum('decisions'), invalid_decisions: sum('invalid_decisions'), findings_total: sum('findings_total'),
      avg_accept_rate: sum('decisions') ? sum('accepted') / sum('decisions') : null,
      total_cost_usd: costByAgent.length ? costByAgent.reduce((n, a) => n + a.value, 0) : null,
      most_active_agent: mostActive?.agent_name ?? null, most_active_agent_id: mostActive?.agent_id ?? null,
      most_active_runs: mostActive?.runs ?? 0, coverage,
    },
    cost_by_agent: costByAgent, cost_by_model: snapshot.models,
  };
}
