import type { AgentPerfRow, PerformanceMetrics, PerfCostSegment, StatPoint } from '@devdigest/shared';

export interface AgentIdentity {
  id: string; name: string; provider: string | null; model: string | null;
}
export interface RunAggregate {
  agentId: string | null; runs: number; costRuns: number; durationRuns: number;
  localRuns: number; ciRuns: number; completedLocalRuns: number;
  totalCost: number | null; avgCost: number | null; avgDuration: number | null; lastRun: string | null;
}
export interface FindingAggregate {
  agentId: string | null; total: number; accepted: number; dismissed: number; pending: number; invalid: number;
  severity: PerformanceMetrics['findings_by_severity']; category: PerformanceMetrics['findings_by_category'];
}
export interface TrendAggregate { agentId: string | null; points: StatPoint[] }
export interface PerformanceSnapshot {
  agents: AgentIdentity[]; runs: RunAggregate[]; findings: FindingAggregate[];
  trends: TrendAggregate[]; models: PerfCostSegment[];
}
export interface PerformanceRowWithTrend { row: AgentPerfRow; points: StatPoint[] }
