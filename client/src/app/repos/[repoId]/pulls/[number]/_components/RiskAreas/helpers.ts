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
  low: "var(--info)",
};

/** Icons of the kinds the brief model is asked to use (course design: RISK_ICON). */
const KIND_ICONS: Readonly<Record<string, IconName>> = {
  security: "Shield",
  deps: "Boxes",
  perf: "Zap",
  db_migration: "Database",
  breaking_api: "AlertOctagon",
};

// Fallback for free-text kinds of older briefs. First match wins.
const KIND_RULES: ReadonlyArray<readonly [RegExp, IconName]> = [
  [/security|auth|secret|permission|token|injection/, "Shield"],
  [/dependency|dependencies|package|library|ioredis|npm|pip/, "Boxes"],
  [/performance|latency|round-trip|n\+1|query|slow/, "Zap"],
  [/data|migration|schema|database/, "Database"],
  [/api|contract|endpoint|interface|compat|breaking/, "AlertOctagon"],
  [/test|coverage/, "FlaskConical"],
  [/doc|documentation|readme/, "FileText"],
  [/config|setting|env/, "Settings"],
  [/regression|behavior|behaviour|logic|bug/, "Bug"],
];

/** Icon of a risk, by keywords in its free-text kind and title; no match gets the generic warning icon. */
export function kindIcon(kind: string, title: string): IconName {
  const key = kind.trim().toLowerCase();
  // Own keys only: a model-written kind such as "constructor" must not resolve to an inherited function.
  const exact = Object.hasOwn(KIND_ICONS, key) ? KIND_ICONS[key as keyof typeof KIND_ICONS] : undefined;
  if (exact) return exact;
  const text =`${kind} ${title}`.toLowerCase();
  return KIND_RULES.find(([pattern]) => pattern.test(text))?.[1] ?? "AlertTriangle";
}
