import { describe, expect, it } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import { ROLE_ORDER } from '../src/modules/smart-diff/constants.js';
import { buildSmartDiff, findingLinesByPath } from '../src/modules/smart-diff/helpers.js';

const file = (path: string, additions = 1, deletions = 0) => ({ path, additions, deletions });

describe('buildSmartDiff', () => {
  it('returns all five groups in role order, even with no files', () => {
    const diff = buildSmartDiff([], new Map());
    expect(diff.groups.map((g) => g.role)).toEqual([...ROLE_ORDER]);
    expect(diff.groups.every((g) => g.files.length === 0)).toBe(true);
    expect(diff.split_suggestion).toEqual({ too_big: false, total_lines: 0, proposed_splits: [] });
  });

  it('keeps the input order inside a group and puts each file in its role', () => {
    const diff = buildSmartDiff(
      [file('src/z.ts'), file('pnpm-lock.yaml'), file('src/a.ts'), file('README.md'), file('src/m.ts')],
      new Map(),
    );
    const byRole = Object.fromEntries(diff.groups.map((g) => [g.role, g.files.map((f) => f.path)]));
    expect(byRole.core).toEqual(['src/z.ts', 'src/a.ts', 'src/m.ts']);
    expect(byRole.boilerplate).toEqual(['pnpm-lock.yaml']);
    expect(byRole.docs).toEqual(['README.md']);
    expect(byRole.tests).toEqual([]);
  });

  it('sums additions and deletions into total_lines and never proposes a split', () => {
    const diff = buildSmartDiff([file('a.ts', 10, 2), file('b.ts', 3, 5)], new Map());
    expect(diff.split_suggestion).toEqual({ too_big: false, total_lines: 20, proposed_splits: [] });
  });

  it('fills finding_lines from the map and leaves other files empty', () => {
    const diff = buildSmartDiff(
      [file('src/a.ts'), file('src/b.ts')],
      findingLinesByPath([{ file: 'src/a.ts', startLine: 4 }]),
    );
    const core = diff.groups.find((g) => g.role === 'core');
    expect(core?.files.map((f) => f.finding_lines)).toEqual([[4], []]);
  });

  it('passes the SmartDiff contract', () => {
    const diff = buildSmartDiff(
      [file('src/a.ts'), file('src/a.test.ts'), file('tsconfig.json'), file('docs/x.md'), file('yarn.lock')],
      findingLinesByPath([{ file: 'src/a.ts', startLine: 2 }]),
    );
    expect(() => SmartDiff.parse(diff)).not.toThrow();
  });
});

describe('findingLinesByPath', () => {
  it('sorts numerically and removes duplicates per file', () => {
    const map = findingLinesByPath([
      { file: 'src/a.ts', startLine: 20 },
      { file: 'src/a.ts', startLine: 3 },
      { file: 'src/a.ts', startLine: 20 },
      { file: 'src/a.ts', startLine: 100 },
      { file: 'src/b.ts', startLine: 7 },
    ]);
    expect(map.get('src/a.ts')).toEqual([3, 20, 100]);
    expect(map.get('src/b.ts')).toEqual([7]);
  });
});
