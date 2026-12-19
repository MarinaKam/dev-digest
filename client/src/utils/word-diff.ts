/* word-diff.ts — word-level diff of two texts (system prompts, skill bodies). */

export type DiffKind = "kept" | "added" | "removed";
export interface DiffPart {
  kind: DiffKind;
  text: string;
}

/** Above this many LCS table cells the diff falls back to whole lines. */
export const WORD_DIFF_MAX_CELLS = 4_000_000;

const WORDS = /\s+|\S+/g;
const LINES = /[^\n]*\n|[^\n]+/g;

function push(parts: DiffPart[], kind: DiffKind, text: string): void {
  if (!text) return;
  const last = parts.at(-1);
  if (last && last.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

function commonEdges(a: string[], b: string[]): { start: number; end: number } {
  const limit = Math.min(a.length, b.length);
  let start = 0;
  while (start < limit && a[start] === b[start]) start++;
  let end = 0;
  while (end < limit - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end++;
  return { start, end };
}

/** Suffix-LCS table: cell (i, j) is the LCS length of a[i..] and b[j..]. */
function lcsTable(a: string[], b: string[]): (i: number, j: number) => number {
  const w = b.length + 1;
  const table = new Uint32Array((a.length + 1) * w);
  const at = (i: number, j: number) => table[i * w + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      table[i * w + j] = a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  return at;
}

/** Walk the table, emitting removed before added inside a gap. */
function lcsParts(a: string[], b: string[], parts: DiffPart[]): void {
  const at = lcsTable(a, b);
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      push(parts, "kept", a[i] ?? "");
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) {
      push(parts, "removed", a[i++] ?? "");
    } else {
      push(parts, "added", b[j++] ?? "");
    }
  }
}

function diffTokens(a: string[], b: string[], useLcs: boolean): DiffPart[] {
  const { start, end } = commonEdges(a, b);
  const parts: DiffPart[] = [];
  push(parts, "kept", a.slice(0, start).join(""));
  const midA = a.slice(start, a.length - end);
  const midB = b.slice(start, b.length - end);
  if (useLcs && (midA.length + 1) * (midB.length + 1) <= WORD_DIFF_MAX_CELLS) {
    lcsParts(midA, midB, parts);
  } else if (useLcs) {
    return wholeLines(a.join(""), b.join(""));
  } else {
    push(parts, "removed", midA.join(""));
    push(parts, "added", midB.join(""));
  }
  push(parts, "kept", a.slice(a.length - end).join(""));
  return parts;
}

function wholeLines(oldText: string, newText: string): DiffPart[] {
  return diffTokens(oldText.match(LINES) ?? [], newText.match(LINES) ?? [], false);
}

/**
 * Word diff: kept + added parts joined give `newText`, kept + removed parts
 * joined give `oldText`. Equal texts give one `kept` part (or none when empty).
 */
export function wordDiff(oldText: string, newText: string): DiffPart[] {
  if (oldText === newText) return oldText ? [{ kind: "kept", text: oldText }] : [];
  return diffTokens(oldText.match(WORDS) ?? [], newText.match(WORDS) ?? [], true);
}
