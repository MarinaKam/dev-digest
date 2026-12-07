import type { FindingRecord } from "@devdigest/shared";
import type { Line } from "../helpers";
import { keysForLine, type CommentThread } from "../comments";

/** Where the page wants the diff to open: a changed file and, optionally, a new-file line. */
export interface DiffTarget {
  path: string;
  line: number | null;
}

/** True when this row is the target line: a new-file line, never a deleted one. */
export function isTargetLine(ln: Line, line: number | null): boolean {
  return line !== null && ln.kind !== "hunk" && ln.kind !== "del" && ln.newNo === line;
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
