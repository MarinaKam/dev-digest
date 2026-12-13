import { describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import {
  blastSummary,
  groupDownstream,
  indexVerdict,
  toBlastRadius,
  toHistoryItems,
} from '../src/modules/blast/helpers.js';
import type { BlastIndexInfo, BlastSource } from '../src/modules/blast/types.js';

const limits = { maxCallersPerSymbol: 20, bfsDepth: 2 };
const caller = (file: string, symbol: string, viaSymbol: string, line: number, rank = 0.5) => ({
  file,
  symbol,
  viaSymbol,
  line,
  rank,
});
const sym = (name: string, file: string) => ({ name, file, kind: 'function' });
const fullInfo: BlastIndexInfo = { status: 'full', lastIndexedSha: 'a1b2c3d' };

// Video-like fixture: 2 symbols, 5 callers in 3 files, 4 endpoints, 2 crons.
const videoSource: BlastSource = {
  changedSymbols: [sym('alpha', 'src/a.ts'), sym('beta', 'src/b.ts')],
  callers: [
    caller('src/x.ts', 'useX', 'alpha', 10, 0.9),
    caller('src/y.ts', 'useY', 'alpha', 20, 0.5),
    caller('src/z.ts', 'useZ', 'alpha', 30, 0.4),
    caller('src/x.ts', 'useX2', 'beta', 40, 0.9),
    caller('src/y.ts', 'useY2', 'beta', 50, 0.5),
  ],
  factsByFile: {
    'src/x.ts': { endpoints: ['GET /a', 'POST /b'], crons: [] },
    'src/y.ts': { endpoints: ['GET /a', 'GET /c'], crons: ['0 * * * *'] },
    'src/z.ts': { endpoints: [], crons: ['0 3 * * *'] },
  },
  limits,
};

describe('groupDownstream', () => {
  it('groups flat callers by viaSymbol into downstream with per-caller facts', () => {
    const downstream = groupDownstream(videoSource);
    expect(downstream).toEqual([
      {
        symbol: 'alpha',
        callers: [
          { name: 'useX', file: 'src/x.ts', line: 10, endpoints: ['GET /a', 'POST /b'], crons: [] },
          { name: 'useY', file: 'src/y.ts', line: 20, endpoints: ['GET /a', 'GET /c'], crons: ['0 * * * *'] },
          { name: 'useZ', file: 'src/z.ts', line: 30, endpoints: [], crons: ['0 3 * * *'] },
        ],
        endpoints_affected: ['GET /a', 'GET /c', 'POST /b'],
        crons_affected: ['0 * * * *', '0 3 * * *'],
      },
      {
        symbol: 'beta',
        callers: [
          { name: 'useX2', file: 'src/x.ts', line: 40, endpoints: ['GET /a', 'POST /b'], crons: [] },
          { name: 'useY2', file: 'src/y.ts', line: 50, endpoints: ['GET /a', 'GET /c'], crons: ['0 * * * *'] },
        ],
        endpoints_affected: ['GET /a', 'GET /c', 'POST /b'],
        crons_affected: ['0 * * * *'],
      },
    ]);
  });

  it("drops a caller that lives in the symbol's own file", () => {
    const downstream = groupDownstream({
      changedSymbols: [sym('alpha', 'src/a.ts')],
      callers: [caller('src/a.ts', 'inner', 'alpha', 3), caller('src/x.ts', 'outer', 'alpha', 4)],
      limits,
    });
    expect(downstream[0]?.callers.map((c) => c.name)).toEqual(['outer']);
  });

  it('orders symbols by max caller rank, then caller count, then name', () => {
    const order = (callers: BlastSource['callers'], names: string[]) =>
      groupDownstream({
        changedSymbols: names.map((n) => sym(n, `src/${n}.ts`)),
        callers,
        limits,
      }).map((g) => g.symbol);

    // rank wins over count
    expect(
      order([caller('f1.ts', 'c', 'low', 1, 0.2), caller('f2.ts', 'c', 'low', 2, 0.2), caller('f3.ts', 'c', 'high', 1, 0.9)], ['low', 'high']),
    ).toEqual(['high', 'low']);
    // all ranks tie -> count desc
    expect(
      order([caller('f1.ts', 'c', 'few', 1, 0), caller('f2.ts', 'c', 'many', 1, 0), caller('f3.ts', 'c', 'many', 2, 0)], ['few', 'many']),
    ).toEqual(['many', 'few']);
    // rank and count tie -> name asc
    expect(
      order([caller('f1.ts', 'c', 'zed', 1, 0), caller('f2.ts', 'c', 'abe', 1, 0)], ['zed', 'abe']),
    ).toEqual(['abe', 'zed']);
    // a symbol with no callers is last, even when its name sorts first
    expect(order([caller('f1.ts', 'c', 'zed', 1, 0)], ['abe', 'zed'])).toEqual(['zed', 'abe']);
  });
});

describe('blastSummary', () => {
  it('counts symbols, callers, distinct endpoints and crons', () => {
    expect(blastSummary(groupDownstream(videoSource))).toBe('2 symbols · 5 callers · 3 endpoints · 2 crons');
    const withFourth = groupDownstream({
      ...videoSource,
      factsByFile: { ...videoSource.factsByFile, 'src/z.ts': { endpoints: ['DELETE /d'], crons: ['0 3 * * *'] } },
    });
    expect(blastSummary(withFourth)).toBe('2 symbols · 5 callers · 4 endpoints · 2 crons');
  });
});

describe('indexVerdict', () => {
  const info = (over: Partial<BlastIndexInfo>): BlastIndexInfo => ({ ...fullInfo, ...over });
  it.each([
    [info({ status: 'full' }), { degraded: false, reason: null }],
    [info({ status: 'partial' }), { degraded: true, reason: 'index_partial' }],
    [info({ status: 'failed' }), { degraded: true, reason: 'index_failed' }],
    [info({ status: 'degraded', degradedReason: 'repo_too_large' }), { degraded: true, reason: 'repo_too_large' }],
    [info({ status: 'degraded', degradedReason: 'weird' }), { degraded: true, reason: 'no_data' }],
    [info({ status: 'degraded' }), { degraded: true, reason: 'no_data' }],
  ])('maps %o', (input, expected) => {
    expect(indexVerdict(input)).toEqual(expected);
  });
});

describe('toBlastRadius', () => {
  it("lets the facade's own degraded reason win over a clean index state", () => {
    const out = toBlastRadius({
      source: { changedSymbols: [], callers: [], degraded: true, reason: 'no_data', limits },
      verdict: indexVerdict(fullInfo),
      info: fullInfo,
      history: [],
    });
    expect(out.degraded).toBe(true);
    expect(out.reason).toBe('no_data');
  });

  it('keeps the index verdict reason over the facade one and maps limits and sha', () => {
    const info: BlastIndexInfo = { status: 'partial', lastIndexedSha: '' };
    const out = toBlastRadius({
      source: { ...videoSource, degraded: true, reason: 'no_data' },
      verdict: indexVerdict(info),
      info,
      history: [],
    });
    expect(out.reason).toBe('index_partial');
    expect(out.indexed_sha).toBeNull();
    expect(out.limits).toEqual({ max_callers_per_symbol: 20, bfs_depth: 2 });
    expect(out.index_status).toBe('partial');
  });

  it('every output parses with BlastRadius.strict()', () => {
    const outputs = [
      toBlastRadius({ source: videoSource, verdict: indexVerdict(fullInfo), info: fullInfo, history: toHistoryItems([]) }),
      toBlastRadius({
        source: { changedSymbols: [], callers: [], degraded: true, reason: 'flag_off', limits },
        verdict: indexVerdict({ status: 'failed', lastIndexedSha: '' }),
        info: { status: 'failed', lastIndexedSha: '' },
        history: [],
      }),
    ];
    for (const out of outputs) expect(() => BlastRadius.strict().parse(out)).not.toThrow();
  });
});

describe('toHistoryItems', () => {
  it('uses updatedAt, then openedAt, then an empty merged_at; notes is empty', () => {
    const updatedAt = new Date('2026-01-02T03:04:05.000Z');
    const openedAt = new Date('2026-01-01T00:00:00.000Z');
    const row = { number: 17, title: 't', author: 'a', overlap: ['x.ts'] };
    const items = toHistoryItems([
      { ...row, updatedAt, openedAt },
      { ...row, updatedAt: null, openedAt },
      { ...row, updatedAt: null, openedAt: null },
    ]);
    expect(items.map((i) => i.merged_at)).toEqual([updatedAt.toISOString(), openedAt.toISOString(), '']);
    expect(items[0]).toMatchObject({ pr_number: 17, files_overlap: ['x.ts'], notes: '' });
  });
});
