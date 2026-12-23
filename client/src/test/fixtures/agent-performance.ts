import { AgentPerf, AgentPerfRow, AgentStats, PerformanceRuns, PerformanceRun } from '@devdigest/shared';

export const PERFORMANCE_AGENT = '00000000-0000-4000-8000-000000000010';
export const PERFORMANCE_PERIOD = { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z', timezone: 'UTC' as const };
export function makePerformanceRow(overrides: Partial<AgentPerfRow> = {}): AgentPerfRow {
  return AgentPerfRow.strict().parse({
    agent_id: PERFORMANCE_AGENT, agent_name: 'Security', provider: 'openai', model: 'old',
    period: PERFORMANCE_PERIOD, cost_basis: 'recorded_unreconciled', runs: 3, findings_total: 4,
    accepted: 1, dismissed: 1, pending: 1, decisions: 2, invalid_decisions: 1,
    accept_rate: 0.5, dismiss_rate: 0.5, avg_findings_per_run: 2,
    total_cost_usd: 0.0001, avg_cost_usd: 0.00005, avg_latency_ms: 1200, last_run_at: '2026-01-20T00:00:00.000Z',
    coverage: { cost_runs: 2, missing_cost_runs: 1, duration_runs: 2, local_runs: 2, ci_runs: 1 },
    findings_by_severity: { CRITICAL: 1, WARNING: 2, SUGGESTION: 0, Other: 1 },
    findings_by_category: { bug: 1, security: 2, perf: 0, style: 0, test: 0, Other: 1 },
    trend: [1, 3], ...overrides,
  });
}
export function makePerformance(overrides: Partial<AgentPerf> = {}): AgentPerf {
  const row = makePerformanceRow();
  return AgentPerf.strict().parse({
    period: PERFORMANCE_PERIOD, cost_basis: 'recorded_unreconciled', agents: [row],
    summary: { runs: 3, total_cost_usd: 0.0001, avg_accept_rate: 0.5,
      most_active_agent: 'Security', most_active_agent_id: PERFORMANCE_AGENT, most_active_runs: 3,
      accepted: 1, dismissed: 1, pending: 1, decisions: 2, invalid_decisions: 1, findings_total: 4, coverage: row.coverage },
    cost_by_agent: [{ key: PERFORMANCE_AGENT, label: 'Security', value: 0.0001 }],
    cost_by_model: [{ key: '["openai","old"]', label: 'openai / old', value: 0.0001 }], ...overrides,
  });
}
export function makeAgentStats(overrides: Partial<AgentStats> = {}): AgentStats {
  const { provider: _provider, model: _model, trend: _trend, ...metrics } = makePerformanceRow();
  return AgentStats.strict().parse({ ...metrics, trend: [{ label: PERFORMANCE_PERIOD.from, value: 1 }, { label: PERFORMANCE_PERIOD.to, value: 3 }], ...overrides });
}
export function makePerformanceRun(overrides: Partial<PerformanceRun> = {}): PerformanceRun {
  return PerformanceRun.strict().parse({ run_id: '00000000-0000-4000-8000-000000000100',
    ran_at: '2026-01-20T00:00:00.000Z', status: 'done', source: 'local', pr_id: null, repo_id: null,
    pr_number: null, tokens_in: 20, tokens_out: 10, cost_usd: 0.00005, findings_count: 4, trace_available: true, ...overrides });
}
export function makePerformanceRuns(overrides: Partial<PerformanceRuns> = {}): PerformanceRuns {
  return PerformanceRuns.strict().parse({ period: PERFORMANCE_PERIOD, total: 1, page: 1, page_size: 50, items: [makePerformanceRun()], ...overrides });
}
