import type { EvalRunSummary } from "@devdigest/shared";
import { formatRunCost, hasMetrics, NO_VALUE } from "@/lib/eval-metrics";

/** Cost text of a run; `word` words the note ("unknown" or "incomplete"). */
export function costText(run: EvalRunSummary, word: (note: "unknown" | "incomplete") => string): string {
  const { text, note } = formatRunCost(run);
  if (!note) return text;
  return text === NO_VALUE ? word(note) : `${text} ${word(note)}`;
}

/** Oldest first; the input is not changed. */
export function oldestFirst(runs: readonly EvalRunSummary[]): EvalRunSummary[] {
  return [...runs].sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
}

/** The newest run with metrics, and the run with metrics right before it (AC-49). */
export function latestAndPrevious(runs: readonly EvalRunSummary[]): {
  latest: EvalRunSummary | null;
  previous: EvalRunSummary | null;
} {
  const withMetrics = oldestFirst(runs).filter(hasMetrics).reverse();
  return { latest: withMetrics[0] ?? null, previous: withMetrics[1] ?? null };
}

/** The runs the trend plots: `done` only, oldest first (AC-46). */
export function trendRuns(runs: readonly EvalRunSummary[]): EvalRunSummary[] {
  return oldestFirst(runs).filter((r) => r.status === "done");
}
