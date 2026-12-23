import { describe, expect, it } from 'vitest';
import { performanceDashboard, performanceRows } from '../src/modules/agent-performance/helpers.js';
import type { PerformanceSnapshot } from '../src/modules/agent-performance/types.js';

const period = { from: '2026-01-01T00:00:00.000Z', to: '2026-02-01T00:00:00.000Z' };
describe('performance mapping', () => {
  it('AC-3 AC-4 distinguishes zero-run agents, unknown costs and counted free costs', () => {
    const snapshot: PerformanceSnapshot = {
      agents: [{ id: 'a', name: 'Zero', provider: null, model: null }], findings: [], trends: [], models: [],
      runs: [{ agentId: null, runs: 2, costRuns: 1, durationRuns: 0, localRuns: 1, ciRuns: 1,
        completedLocalRuns: 1, totalCost: 0, avgCost: 0, avgDuration: null, lastRun: period.from }],
    };
    const dashboard = performanceDashboard(snapshot, period);
    // Free orphan spend remains counted, while a zero-run agent has unknown cost.
    expect(dashboard.summary).toMatchObject({ runs: 2, total_cost_usd: 0, most_active_agent: null, avg_accept_rate: null });
    expect(dashboard.agents.map((a) => a.total_cost_usd)).toEqual([null, 0]);
    expect(dashboard.agents[1]?.coverage).toMatchObject({ cost_runs: 1, missing_cost_runs: 1 });
    expect(performanceRows(snapshot, period)[0]?.row.avg_findings_per_run).toBeNull();
  });
  it('AC-3 resolves positive most-active ties by ID regardless of input order or name', () => {
    for (const ids of [['b', 'a'], ['a', 'b']]) {
      const snapshot: PerformanceSnapshot = {
        agents: ids.map((id) => ({ id, name: id === 'a' ? 'Zulu' : 'Alpha', provider: null, model: null })),
        findings: [], trends: [], models: [],
        runs: [...ids, null].map((agentId) => ({ agentId, runs: 2, costRuns: 0, durationRuns: 0,
          localRuns: 2, ciRuns: 0, completedLocalRuns: 2, totalCost: null, avgCost: null,
          avgDuration: null, lastRun: period.from })),
      };
      // Equal positive counts choose the lowest real agent ID, independent of labels and orphan totals.
      expect(performanceDashboard(snapshot, period).summary).toMatchObject({
        most_active_agent_id: 'a', most_active_agent: 'Zulu', most_active_runs: 2,
      });
    }
  });

});
