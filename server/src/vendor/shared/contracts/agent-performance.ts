import { z } from 'zod';
import { RunStatus } from './trace.js';

const Count = z.number().int().nonnegative();
const Metric = z.number().finite().nonnegative().nullable();
const Instant = z.string().datetime({ offset: true });

/** Half-open UTC interval. Calendar validity is checked by Zod's datetime parser. */
export const PerformancePeriodQuery = z.object({ from: Instant, to: Instant }).strict()
  .superRefine(({ from, to }, ctx) => {
    const start = Date.parse(from);
    const end = Date.parse(to);
    const now = Date.now();
    if (!(start < end) || end - start > 366 * 86_400_000 || start >= now || end > now + 300_000) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Invalid period (maximum 366 days; future end tolerance 5 minutes)' });
    }
  }).transform(({ from, to }) => ({
    from: new Date(from).toISOString(),
    to: new Date(Math.min(Date.parse(to), Date.now())).toISOString(),
  }));
export type PerformancePeriodQuery = z.infer<typeof PerformancePeriodQuery>;
export const PerformanceHistoryQuery = z.object({
  from: Instant, to: Instant, page: z.coerce.number().int().min(1).max(42_949_673).default(1),
}).strict().transform(({ page, ...period }, ctx) => {
  const parsed = PerformancePeriodQuery.safeParse(period);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) ctx.addIssue(issue);
    return z.NEVER;
  }
  return { ...parsed.data, page };
});
export type PerformanceHistoryQuery = z.infer<typeof PerformanceHistoryQuery>;
export const PerformancePeriod = z.object({ from: Instant, to: Instant, timezone: z.literal('UTC') });
export type PerformancePeriod = z.infer<typeof PerformancePeriod>;
export const PerformanceCoverage = z.object({
  cost_runs: Count, missing_cost_runs: Count, duration_runs: Count, local_runs: Count, ci_runs: Count,
});
export type PerformanceCoverage = z.infer<typeof PerformanceCoverage>;
export const PerformanceSeverity = z.object({ CRITICAL: Count, WARNING: Count, SUGGESTION: Count, Other: Count });
export const PerformanceCategories = z.object({ bug: Count, security: Count, perf: Count, style: Count, test: Count, Other: Count });

/** Shared global/detail semantics: averages use eligible completed runs, never all runs.
 * Acceptance uses current exclusive decisions on linked local findings; zero denominator is null.
 * Costs are recorded, not reconciled billing; null is unknown and zero is a counted free run. */
export const PerformanceMetrics = z.object({
  period: PerformancePeriod,
  coverage: PerformanceCoverage,
  cost_basis: z.literal('recorded_unreconciled'),
  runs: Count, findings_total: Count, accepted: Count, dismissed: Count, pending: Count,
  decisions: Count, invalid_decisions: Count,
  accept_rate: z.number().min(0).max(1).nullable(),
  dismiss_rate: z.number().min(0).max(1).nullable(),
  avg_findings_per_run: Metric, total_cost_usd: Metric, avg_cost_usd: Metric, avg_latency_ms: Metric,
  last_run_at: Instant.nullable(),
  findings_by_severity: PerformanceSeverity,
  findings_by_category: PerformanceCategories,
});
export type PerformanceMetrics = z.infer<typeof PerformanceMetrics>;

export const PerformanceRun = z.object({
  run_id: z.string().uuid(), ran_at: Instant, status: RunStatus.nullable(), source: z.enum(['local', 'ci']),
  pr_id: z.string().uuid().nullable(), repo_id: z.string().uuid().nullable(), pr_number: Count.nullable(),
  tokens_in: Count.nullable(), tokens_out: Count.nullable(), cost_usd: Metric,
  findings_count: Count.nullable(), trace_available: z.boolean(),
});
export type PerformanceRun = z.infer<typeof PerformanceRun>;
export const PerformanceRuns = z.object({
  period: PerformancePeriod, total: Count, page: Count, page_size: z.literal(50), items: z.array(PerformanceRun).max(50),
});
export type PerformanceRuns = z.infer<typeof PerformanceRuns>;
