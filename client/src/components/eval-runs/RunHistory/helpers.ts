import type { EvalRunSummary } from "@devdigest/shared";

/** Largest number of runs Compare takes. */
export const COMPARE_COUNT = 2;

const DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/** A start time in UTC, so the text does not depend on the machine. */
export function formatStarted(iso: string): string {
  return `${DATE_FORMAT.format(new Date(iso))} UTC`;
}

/** Newest first; the input is not changed. */
export function newestFirst(runs: readonly EvalRunSummary[]): EvalRunSummary[] {
  return [...runs].sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
}

/** Add or remove a run id; a third selection drops the oldest selected one (AC-41). */
export function toggleSelection(selected: readonly string[], id: string): string[] {
  if (selected.includes(id)) return selected.filter((x) => x !== id);
  return [...selected, id].slice(-COMPARE_COUNT);
}

/** The two selected runs, older first; null unless exactly two are selected and still listed. */
export function comparePair(runs: readonly EvalRunSummary[], selected: readonly string[]): [string, string] | null {
  const picked = runs.filter((r) => selected.includes(r.id));
  if (picked.length !== COMPARE_COUNT) return null;
  const [older, newer] = picked.sort((a, b) => Date.parse(a.started_at) - Date.parse(b.started_at));
  return older && newer ? [older.id, newer.id] : null;
}
