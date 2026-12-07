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

describe('TiktokenTokenizer.count is linear in the text length', () => {
  it('counts 204,800 identical letters quickly and as the exact 25,600', T, () => {
    const { n, ms } = timed('a'.repeat(N));
    expect(ms).toBeLessThan(2000);
    expect(n).toBe(25_600);
  });

  it.each([
    ['spaces', ' '.repeat(N)],
    ['newlines', '\n'.repeat(N)],
    ['equals', '='.repeat(N)],
    ['CJK', '中'.repeat(N)],
    ['emoji', '🙂'.repeat(N / 2)],
  ])('finishes a long run of %s under 3 s', T, (_name, text) => {
    const { n, ms } = timed(text);
    expect(ms).toBeLessThan(3000);
    expect(n).toBeGreaterThan(0);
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
