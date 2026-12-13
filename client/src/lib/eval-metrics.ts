/* eval-metrics.ts — pure rules for eval numbers: formatting, deltas, warnings. */
import type { EvalCase, EvalRunSkill, EvalRunStatus, EvalRunSummary } from "@devdigest/shared";
import { formatCost } from "@/lib/onboarding";

export const NO_VALUE = "—";
export const NOT_AVAILABLE = "n/a";

/** A run shows metrics only when it is `done` or `partial` (D-P12). */
export function hasMetrics(run: Pick<EvalRunSummary, "status">): boolean {
  return run.status === "done" || run.status === "partial";
}

/** 0.82 gives "82%"; null (zero denominator, AC-36) gives "n/a"; a run without metrics "—". */
export function formatMetric(value: number | null | undefined, status?: EvalRunStatus): string {
  if (status && status !== "done" && status !== "partial") return NO_VALUE;
  if (value == null || !Number.isFinite(value)) return NOT_AVAILABLE;
  return `${Math.round(value * 100)}%`;
}

export type CostNote = "unknown" | "incomplete" | null;

/** D-P11: `text` is the amount or "—"; `note` is a code the view words from messages. */
export function formatRunCost(run: Pick<EvalRunSummary, "cost_usd" | "cost_complete">): {
  text: string;
  note: CostNote;
} {
  if (run.cost_usd == null) return { text: NO_VALUE, note: run.cost_complete ? null : "unknown" };
  return { text: formatCost(run.cost_usd), note: run.cost_complete ? null : "incomplete" };
}

/** Whole points between two ratios (0.78 to 0.82 is 4); null when a value is missing. */
export function deltaPoints(from: number | null | undefined, to: number | null | undefined): number | null {
  if (from == null || to == null) return null;
  return Math.round((to - from) * 100);
}

/** "N / M passing" counts only cases with an outcome; `total` is the set size (AC-15). */
export function passingCount(cases: Pick<EvalCase, "last_outcome">[]): {
  passed: number;
  withOutcome: number;
  total: number;
} {
  const outcomes = cases.filter((c) => c.last_outcome != null);
  const passed = outcomes.filter((c) => c.last_outcome?.outcome === "passed").length;
  return { passed, withOutcome: outcomes.length, total: cases.length };
}

export type CompareWarning =
  | { code: "dataset_version"; from: number; to: number }
  | { code: "trials"; from: number; to: number }
  | { code: "partial"; runIds: string[] };

type RunKey = Pick<EvalRunSummary, "id" | "dataset_version" | "trials" | "status">;

/** AC-44: what makes two runs not directly comparable. Older run first. */
export function compareWarnings(older: RunKey, newer: RunKey): CompareWarning[] {
  const warnings: CompareWarning[] = [];
  if (older.dataset_version !== newer.dataset_version) {
    warnings.push({ code: "dataset_version", from: older.dataset_version, to: newer.dataset_version });
  }
  if (older.trials !== newer.trials) warnings.push({ code: "trials", from: older.trials, to: newer.trials });
  const partial = [older, newer].filter((r) => r.status === "partial").map((r) => r.id);
  if (partial.length > 0) warnings.push({ code: "partial", runIds: partial });
  return warnings;
}

export type ChangeBlocker =
  | "no_previous"
  | "latest_not_done"
  | "previous_not_done"
  | "dataset_version"
  | "trials";

/** AC-49: why no change arrow is shown, or null when the change may be shown. */
export function changeBlocker(
  latest: RunKey,
  previous: RunKey | null | undefined,
): ChangeBlocker | null {
  if (!previous) return "no_previous";
  if (latest.status !== "done") return "latest_not_done";
  if (previous.status !== "done") return "previous_not_done";
  if (latest.dataset_version !== previous.dataset_version) return "dataset_version";
  if (latest.trials !== previous.trials) return "trials";
  return null;
}

export interface SkillChanges {
  added: EvalRunSkill[];
  removed: EvalRunSkill[];
  changed: { name: string; from: EvalRunSkill; to: EvalRunSkill }[];
}

/** AC-43: skills of two runs matched by name; changed means another version or text. */
export function skillChanges(older: EvalRunSkill[], newer: EvalRunSkill[]): SkillChanges {
  const before = new Map(older.map((s) => [s.name, s]));
  const after = new Map(newer.map((s) => [s.name, s]));
  const changed: SkillChanges["changed"] = [];
  for (const [name, to] of after) {
    const from = before.get(name);
    if (from && (from.body !== to.body || from.version !== to.version)) changed.push({ name, from, to });
  }
  return {
    added: newer.filter((s) => !before.has(s.name)),
    removed: older.filter((s) => !after.has(s.name)),
    changed,
  };
}
