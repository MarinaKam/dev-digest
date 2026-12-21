import type { LogLine } from "@devdigest/ui";
import type { RunStatus, RunTrace } from "@devdigest/shared";
import { DRAWER_STATUS, DRAWER_STATUS_FALLBACK } from "./constants";

interface RawEvent {
  t: string;
  kind: string;
  msg: string;
}

/** Map run-bus events to the LiveLogStream LogLine shape. */
export function eventsToLog(events: RawEvent[]): LogLine[] {
  return events.map((e) => ({ t: e.t, k: e.kind as LogLine["k"], m: e.msg }));
}

/** Map a persisted trace's log to the LiveLogStream LogLine shape. */
export function traceLog(trace: RunTrace | null | undefined): LogLine[] {
  return trace?.log.map((l) => ({ t: l.t, k: l.kind as LogLine["k"], m: l.msg })) ?? [];
}

/** Seconds-formatted duration. */
export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)}s`;
}

/** Token in→out summary (e.g. "12k→1.5k"). */
export function formatTokens(tokensIn: number, tokensOut: number): string {
  return `${(tokensIn / 1000).toFixed(0)}k→${(tokensOut / 1000).toFixed(1)}k`;
}

/** Compact token count: "317", "4.2k", "12k" (lowercase k, one decimal, no trailing ".0"). */
export function formatCompactTokens(count: number): string {
  if (count < 1000) return String(count);
  return `${(count / 1000).toFixed(1).replace(/\.0$/, "")}k`;
}

export type DrawerRunStatus = "running" | "completed" | "failed" | "cancelled" | "unavailable";

/** The status the drawer shows, read from the run's row in the PR's run history. */
export function drawerRunStatus(status: RunStatus | null | undefined): DrawerRunStatus {
  // The rows are not parsed at runtime, so an unknown status from a newer server misses the map.
  return (status ? DRAWER_STATUS[status] : undefined) ?? DRAWER_STATUS_FALLBACK;
}

export { formatMultiAgentCost as formatCost } from "@/lib/utils/multiAgentEstimate";
