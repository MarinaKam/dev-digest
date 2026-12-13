// Timing guards for TiktokenTokenizer.count (a quadratic regression was fixed in 313b603).
// Run on an idle machine: `pnpm test:perf`. Not part of the default suite because
// wall-clock ratios are not reliable under parallel load.
import { describe, expect, it } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const N = 204_800;
const T = { timeout: 10_000 };

// Why sizes are compared instead of wall-clock time: an absolute limit (e.g.
// "< 3 s") fails on a loaded machine although the code is fine. A quadratic
// regression doubles the cost ratio (about 4x for 2x the input, linear is
// about 2x), and load slows both measurements alike, so the ratio is stable.
const MAX_RATIO = 3;
const CATASTROPHE_MS = 20_000;
const REPS = 3;

function minMs(fn: (text: string) => unknown, text: string): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < REPS; i++) {
    const t0 = performance.now();
    fn(text);
    best = Math.min(best, performance.now() - t0);
  }
  return best;
}

// time(2L) / time(L) for `make(len)`; the minimum of REPS runs damps noise.
function growthRatio(
  make: (len: number) => string,
  fn: (text: string) => unknown,
  len: number,
): { ratio: number; small: number; large: number } {
  fn(make(1024)); // warm-up: JIT and the encoder's lazy setup
  const small = minMs(fn, make(len));
  const large = minMs(fn, make(len * 2));
  return { ratio: large / small, small, large };
}

const count = (text: string): number => new TiktokenTokenizer().count(text);

describe('growthRatio detects a quadratic counter (self-check of the ratio assertion)', () => {
  it('reports a ratio above the limit for a deliberately O(n^2) function', T, () => {
    const quadratic = (text: string): number => {
      let acc = 0;
      for (let i = 0; i < text.length; i++) {
        for (let j = 0; j < text.length; j++) acc += j & 1;
      }
      return acc;
    };
    const { ratio, small, large } = growthRatio((len) => 'a'.repeat(len), quadratic, 16_000);
    console.log(`self-check quadratic: ${small.toFixed(1)} -> ${large.toFixed(1)} ms, ratio ${ratio.toFixed(2)}`);
    expect(ratio).toBeGreaterThan(MAX_RATIO);
  });
});

describe('TiktokenTokenizer.count is linear in the text length', () => {
  it.each([
    ['letters', (len: number) => 'a'.repeat(len)],
    ['spaces', (len: number) => ' '.repeat(len)],
    ['newlines', (len: number) => '\n'.repeat(len)],
    ['equals', (len: number) => '='.repeat(len)],
    ['CJK', (len: number) => '中'.repeat(len)],
    ['emoji', (len: number) => '🙂'.repeat(len / 2)],
  ])('doubling a long run of %s grows the time about linearly', T, (_name, make) => {
    const { ratio, small, large } = growthRatio(make, count, N / 8);
    console.log(`${_name}: ${small.toFixed(1)} -> ${large.toFixed(1)} ms, ratio ${ratio.toFixed(2)}`);
    expect(large).toBeLessThan(CATASTROPHE_MS);
    // A tiny denominator makes the ratio meaningless: demand a measurable base.
    expect(small).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(MAX_RATIO);
  });
});
