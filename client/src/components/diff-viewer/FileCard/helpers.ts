import type { FindingRecord } from "@devdigest/shared";
import type { Line } from "../helpers";
import { keysForLine, type CommentThread } from "../comments";

/** Where the page wants the diff to open: a changed file and, optionally, a new-file line. */
export interface DiffTarget {
  path: string;
  line: number | null;
  /** Last line of a highlighted range (>= line); null = only `line`. */
  end?: number | null;
  /** Severity of the risk the link came from; null = accent (Review focus). */
  tone?: "high" | "medium" | "low" | null;
}

const TONE_COLOR = { high: "var(--crit)", medium: "var(--warn)", low: "var(--info)" } as const;

/** CSS colour of the target highlight: the severity variable, accent when there is no tone. */
export function toneColor(tone: DiffTarget["tone"]): string {
  return tone ? TONE_COLOR[tone] : "var(--accent)";
}

/** True when this row is the target line: a new-file line in `line..end`, never a deleted one. */
export function isTargetLine(ln: Line, target: Pick<DiffTarget, "line" | "end"> | null): boolean {
  if (!target || target.line === null || ln.kind === "hunk" || ln.kind === "del" || ln.newNo == null) return false;
  return ln.newNo >= target.line && ln.newNo <= (target.end ?? target.line);
}

const NO_FINDINGS: FindingRecord[] = [];

/** Findings anchored to a given parsed line (keyed `RIGHT:<new line>`). */
export function findingsForLine(ln: Line, byKey: Map<string, FindingRecord[]>): FindingRecord[] {
  if (byKey.size === 0) return NO_FINDINGS;
  const out: FindingRecord[] = [];
  for (const key of keysForLine(ln)) {
    const list = byKey.get(key);
    if (list) out.push(...list);
  }
  return out.length === 0 ? NO_FINDINGS : out;
}

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
export function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}
