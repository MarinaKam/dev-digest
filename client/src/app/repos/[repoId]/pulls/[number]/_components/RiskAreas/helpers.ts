import type { IconName } from "@devdigest/ui";
import type { RiskSeverity } from "@devdigest/shared";

/** A file reference of a risk: `path`, `path:start` or `path:start-end`. */
export interface FileRef {
  path: string;
  start: number | null;
  end: number | null;
}

const REF_PATTERN = /^(.*?)(?::(\d+)(?:-(\d+))?)?$/;

/** Splits `path[:start[-end]]`; a ref without a line range has `start: null`. */
export function parseRef(ref: string): FileRef {
  const match = REF_PATTERN.exec(ref);
  const path = match?.[1] || ref;
  const start = match?.[2] ? Number(match[2]) : null;
  const end = match?.[3] ? Number(match[3]) : null;
  return { path, start, end };
}

/** Text colour of the kind icon, by severity (never white on a fill). */
export const SEVERITY_COLOR: Record<RiskSeverity, string> = {
  high: "var(--crit)",
  medium: "var(--warn)",
  low: "var(--text-muted)",
};

const KIND_ICON: Record<string, IconName> = {
  security: "Shield",
  performance: "Gauge",
  behavior: "Zap",
  bug: "Bug",
  test: "FlaskConical",
  data: "Database",
};

/** Icon of a risk kind; an unknown kind gets the generic warning icon. */
export function kindIcon(kind: string): IconName {
  return KIND_ICON[kind.toLowerCase()] ?? "AlertTriangle";
}
