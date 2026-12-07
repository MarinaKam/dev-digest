import { getEncoding } from 'js-tiktoken';
import { describe, expect, it } from 'vitest';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';

const enc = getEncoding('cl100k_base');
const exact = (s: string): number => enc.encode(s).length;
const N = 204_800;
const T = { timeout: 10_000 };

function timed(text: string): { n: number; ms: number } {
  const t0 = performance.now();
  const n = new TiktokenTokenizer().count(text);
  const ms = performance.now() - t0;
  console.log(`tokenizer count of ${text.length} units: ${Math.round(ms)} ms -> ${n}`);
  return { n, ms };
}

// mulberry32: small seeded PRNG, deterministic across runs
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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
  it('counts 204,800 identical letters as the exact 25,600', T, () => {
    const { n, ms } = timed('a'.repeat(N));
    expect(ms).toBeLessThan(CATASTROPHE_MS);
    expect(n).toBe(25_600);
  });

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
    expect(count(make(N))).toBeGreaterThan(0);
    // A tiny denominator makes the ratio meaningless: demand a measurable base.
    expect(small).toBeGreaterThan(2);
    expect(ratio).toBeLessThan(MAX_RATIO);
  });

  it('does not split a surrogate pair: 64 emoji chunk equals exact', T, () => {
    const s = '🙂'.repeat(64);
    expect(new TiktokenTokenizer().count(s)).toBe(exact(s));
    const long = '🙂'.repeat(200);
    expect(Math.abs(new TiktokenTokenizer().count(long) - exact(long))).toBeLessThanOrEqual(4);
  });

  it('equals the exact encoder for ordinary text (200 seeded cases)', T, () => {
    const rand = rng(20261206);
    const alphabet = 'abcXYZ0123456789.,;:(){}[]=+-_/"\'';
    const tokenizer = new TiktokenTokenizer();
    for (let c = 0; c < 200; c++) {
      const words: string[] = [];
      const count = 1 + Math.floor(rand() * 60);
      for (let w = 0; w < count; w++) {
        const len = 1 + Math.floor(rand() * 64);
        let word = '';
        for (let i = 0; i < len; i++) word += alphabet[Math.floor(rand() * alphabet.length)];
        words.push(word);
      }
      let s = words[0] as string;
      for (const w of words.slice(1)) s += (rand() < 0.2 ? '\n' : ' ') + w;
      expect(tokenizer.count(s)).toBe(exact(s));
    }
  });

  it('takes the exact path at 64 code points and chunks at 65', T, () => {
    const t = new TiktokenTokenizer();
    const r64 = 'a'.repeat(64);
    const r65 = 'a'.repeat(65);
    expect(t.count(r64)).toBe(exact(r64));
    expect(Math.abs(t.count(r65) - exact(r65))).toBeLessThanOrEqual(2);
    const s64 = ' '.repeat(64);
    expect(t.count(s64)).toBe(exact(s64));
  });
});
