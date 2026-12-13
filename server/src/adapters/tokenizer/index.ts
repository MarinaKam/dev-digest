/**
 * tokenizer adapter — token counter shared by every module that sizes text.
 *
 * Callers (all through `count()`): project-context list/read/save, review runs
 * (reviews/run-executor.ts), the intent raw PR diff, and the repo-map budget
 * search (repo-intel/pipeline). The repo-map renderer binary-searches the
 * largest set of symbols that fits a token budget, calling `count()` ≤ ~13 times.
 *
 * Default impl: js-tiktoken `cl100k_base` (pure-JS, no natives). The encoder is
 * lazy-initialised (loading the BPE ranks is the heavy part) and any failure
 * falls back to the `ceil(chars / 4)` heuristic — callers must never see a throw.
 *
 * Linear-time rule: js-tiktoken's BPE merge is quadratic in the length of ONE
 * pre-tokenizer piece, and a run of letters, spaces, `=` or CJK is one piece
 * (measured: 'a'.repeat(20_000) takes ~15 s, 204_800 would take ~27 min on the
 * single API process). `count()` therefore cuts any run of non-whitespace or of
 * whitespace longer than MAX_PIECE code points into slices of at most MAX_PIECE
 * code points and MAX_PIECE UTF-8 bytes and sums
 * the slices. Text without such a run is encoded in one call, so its count is
 * exact; a longer run may differ by a token at each cut.
 *
 * Swappable in tests via a mock counter (ContainerOverrides.tokenizer).
 */
import { getEncoding, type Tiktoken } from 'js-tiktoken';
import type { Tokenizer } from '../../modules/repo-intel/ports.js';

/** Heuristic fallback used before/instead of a real encoder. */
export function approxTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Longest run (in code points) encoded in one piece; longer runs are sliced. */
export const MAX_PIECE = 64;

const LONG_RUN = new RegExp(`\\S{${MAX_PIECE + 1},}|\\s{${MAX_PIECE + 1},}`, 'u');

function utf8Size(cp: number): number {
  return cp < 0x80 ? 1 : cp < 0x800 ? 2 : cp < 0x10000 ? 3 : 4;
}

/**
 * Splits `text` so that no segment holds a run longer than MAX_PIECE code
 * points: text between long runs is kept as-is, each long run is cut by code
 * point into slices of at most MAX_PIECE code points AND MAX_PIECE UTF-8 bytes
 * (BPE works on bytes: 64 CJK characters are 192 bytes and cost ~9x a 64-letter
 * slice); a surrogate pair is never split. Returns [text] when nothing is long.
 */
export function splitLongRuns(text: string): string[] {
  if (!LONG_RUN.test(text)) return [text];
  const segments: string[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(LONG_RUN.source, 'gu'))) {
    if (m.index > last) segments.push(text.slice(last, m.index));
    let slice = '';
    let points = 0;
    let bytes = 0;
    for (const ch of m[0]) {
      const size = utf8Size(ch.codePointAt(0) as number);
      if (points === MAX_PIECE || bytes + size > MAX_PIECE) {
        segments.push(slice);
        slice = '';
        points = 0;
        bytes = 0;
      }
      slice += ch;
      points += 1;
      bytes += size;
    }
    if (slice) segments.push(slice);
    last = m.index + m[0].length;
  }
  if (last < text.length) segments.push(text.slice(last));
  return segments;
}

export class TiktokenTokenizer implements Tokenizer {
  private enc?: Tiktoken;
  private broken = false;

  count(text: string): number {
    if (this.broken) return approxTokens(text);
    try {
      this.enc ??= getEncoding('cl100k_base');
      const enc = this.enc;
      let total = 0;
      for (const segment of splitLongRuns(text)) total += enc.encode(segment).length;
      return total;
    } catch {
      // BPE load failed once — don't retry per call; stick to the heuristic.
      this.broken = true;
      return approxTokens(text);
    }
  }
}
