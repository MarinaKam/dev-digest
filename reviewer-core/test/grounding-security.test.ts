import { describe, it, expect } from 'vitest';
import type { Finding } from '@devdigest/shared';
import { groundFindings } from '../src/grounding.js';
import { parseUnifiedDiff } from '../src/diff.js';

const diff = parseUnifiedDiff(
  ['diff --git a/a.ts b/a.ts', '--- a/a.ts', '+++ b/a.ts', '@@ -1,1 +10,2 @@', '+x', '+y', ''].join('\n'),
);

const finding = (start_line: number, end_line: number): Finding => ({
  id: 'f',
  severity: 'WARNING',
  category: 'bug',
  title: 't',
  file: 'a.ts',
  start_line,
  end_line,
  rationale: 'r',
  confidence: 0.5,
  kind: 'finding',
});

describe('groundFindings — hostile line ranges', () => {
  it('a 1e15 end_line returns at once and keeps a range that covers the hunk', () => {
    const t = Date.now();
    const r = groundFindings([finding(1, 1e15)], diff);
    expect(Date.now() - t).toBeLessThan(500);
    expect(r.kept).toHaveLength(1);
  });

  it('a huge range that misses the hunk is dropped, also at the far end', () => {
    expect(groundFindings([finding(1e14, 1e15)], diff).dropped).toHaveLength(1);
    expect(groundFindings([finding(-1e15, 5)], diff).dropped).toHaveLength(1);
  });

  it('start > end is normalised; negatives and non-finite values never hang', () => {
    expect(groundFindings([finding(11, 10)], diff).kept).toHaveLength(1);
    expect(groundFindings([finding(-5, -1)], diff).dropped).toHaveLength(1);
    expect(groundFindings([finding(1, Number.POSITIVE_INFINITY)], diff).kept).toHaveLength(1);
    expect(groundFindings([finding(Number.NaN, 11)], diff).dropped).toHaveLength(1);
  });
});
