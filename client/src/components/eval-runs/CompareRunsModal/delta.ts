import type { EvalRunSummary } from "@devdigest/shared";
import { deltaPoints, formatMetric, formatRunCost, hasMetrics, type CostNote } from "@/lib/eval-metrics";

export type Delta = { kind: "missing" } | { kind: "none" } | { kind: "up" | "down"; amount: number };
export type DeltaUnit = "points" | "count" | "cost";
/** Which way is better; cost has no good or bad direction (AC-42). */
export type Direction = "higherBetter" | "lowerBetter" | "neutral";

export interface MetricSpec {
  key: "recall" | "precision" | "grounding" | "invalidCitations" | "casesPassed" | "cost";
  unit: DeltaUnit;
  direction: Direction;
  value: (run: EvalRunSummary) => { text: string; note: CostNote };
  /** Raw numbers for the difference; null when the run has none. */
  read: (run: EvalRunSummary) => number | null;
}

const EPSILON = 1e-9;

function fromDiff(diff: number | null): Delta {
  if (diff == null) return { kind: "missing" };
  if (Math.abs(diff) < EPSILON) return { kind: "none" };
  return { kind: diff > 0 ? "up" : "down", amount: Math.abs(diff) };
}

const plain = (text: string) => ({ text, note: null });
const ratio = (read: (run: EvalRunSummary) => number | null) => (run: EvalRunSummary) =>
  plain(formatMetric(read(run), run.status));

export const METRIC_SPECS: readonly MetricSpec[] = [
  { key: "recall", unit: "points", direction: "higherBetter", read: (r) => r.recall, value: ratio((r) => r.recall) },
  { key: "precision", unit: "points", direction: "higherBetter", read: (r) => r.precision, value: ratio((r) => r.precision) },
  {
    key: "grounding",
    unit: "points",
    direction: "higherBetter",
    read: (r) => r.grounding_pass_rate,
    value: ratio((r) => r.grounding_pass_rate),
  },
  {
    key: "invalidCitations",
    unit: "count",
    direction: "lowerBetter",
    read: (r) => r.invalid_citations,
    value: (r) => plain(hasMetrics(r) ? String(r.invalid_citations) : "—"),
  },
  {
    key: "casesPassed",
    unit: "count",
    direction: "higherBetter",
    read: (r) => r.cases_passed,
    value: (r) => plain(hasMetrics(r) ? `${r.cases_passed} / ${r.cases_total}` : "—"),
  },
  { key: "cost", unit: "cost", direction: "neutral", read: (r) => r.cost_usd, value: (r) => formatRunCost(r) },
];

/** Difference newer minus older; missing when either run has no metrics or no value (AC-42). */
export function metricDelta(spec: MetricSpec, older: EvalRunSummary, newer: EvalRunSummary): Delta {
  if (!hasMetrics(older) || !hasMetrics(newer)) return { kind: "missing" };
  const from = spec.read(older);
  const to = spec.read(newer);
  if (spec.unit === "points") return fromDiff(deltaPoints(from, to));
  return fromDiff(from == null || to == null ? null : to - from);
}
