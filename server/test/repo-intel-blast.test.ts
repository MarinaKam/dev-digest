import { describe, expect, it, vi } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { BFS_DEPTH, MAX_CALLERS_PER_SYMBOL } from '../src/modules/repo-intel/constants.js';

/**
 * Blast read through the facade: per-symbol cap, no-clone option, limits.
 * Hermetic: the service's `repo` is patched, no Postgres, no clone.
 */

const LIMITS = { maxCallersPerSymbol: MAX_CALLERS_PER_SYMBOL, bfsDepth: BFS_DEPTH };

interface CallerRow {
  fromPath: string;
  toSymbol: string;
  line: number;
  rank: number;
}

function sym(path: string, name: string) {
  return { path, name, kind: 'function', line: 1, endLine: 5, exported: true, signature: null };
}

function build(opts: {
  flag?: boolean;
  state?: { status: string } | null;
  declared?: ReturnType<typeof sym>[];
  callers?: CallerRow[];
}) {
  const spies = {
    getRepoBasics: vi.fn(async () => {
      throw new Error('clone must not be read');
    }),
    symbols: vi.fn(async () => {
      throw new Error('codeIndex must not be read');
    }),
    extractEndpoints: vi.fn(() => {
      throw new Error('sourceParser must not be used');
    }),
  };
  const container = {
    config: { repoIntelEnabled: opts.flag ?? true },
    db: {} as never,
    codeIndex: { symbols: spies.symbols, references: spies.symbols },
    sourceParser: { extractEndpoints: spies.extractEndpoints },
  } as never;
  const svc = new RepoIntelService(container);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => (opts.state === undefined ? { status: 'full' } : opts.state),
    getSymbolRows: async (_repo: string, paths: string[]) =>
      paths.includes('src/changed.ts') ? (opts.declared ?? []) : [],
    getResolvedCallers: async () => opts.callers ?? [],
    getFileFacts: async () => [],
    getRepoBasics: spies.getRepoBasics,
  };
  return { svc, spies };
}

const declared = [sym('src/changed.ts', 'hot'), sym('src/changed.ts', 'cold')];

describe('RepoIntel facade — getBlastRadius', () => {
  it('caps callers per changed symbol, not in total', async () => {
    const callers: CallerRow[] = [];
    for (let i = 0; i < 25; i += 1) {
      callers.push({ fromPath: `src/hot${i}.ts`, toSymbol: 'hot', line: 3, rank: 0.9 });
    }
    for (let i = 0; i < 3; i += 1) {
      callers.push({ fromPath: `src/cold${i}.ts`, toSymbol: 'cold', line: 3, rank: 0.1 });
    }
    const { svc } = build({ declared, callers });
    const res = await svc.getBlastRadius('r1', ['src/changed.ts']);
    expect(res.callers.filter((c) => c.viaSymbol === 'hot')).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(res.callers.filter((c) => c.viaSymbol === 'cold')).toHaveLength(3);
  });

  it('keeps the highest-ranked callers of each symbol, ties by file', async () => {
    const callers: CallerRow[] = [
      { fromPath: 'src/z.ts', toSymbol: 'hot', line: 1, rank: 0.5 },
      { fromPath: 'src/c.ts', toSymbol: 'hot', line: 9, rank: 0.5 },
      { fromPath: 'src/b.ts', toSymbol: 'hot', line: 2, rank: 0.5 },
      { fromPath: 'src/low.ts', toSymbol: 'hot', line: 1, rank: 0.01 },
    ];
    for (let i = 0; i < MAX_CALLERS_PER_SYMBOL - 2; i += 1) {
      callers.push({ fromPath: `src/top${String(i).padStart(2, '0')}.ts`, toSymbol: 'hot', line: 1, rank: 0.9 });
    }
    const { svc } = build({ declared, callers });
    const res = await svc.getBlastRadius('r1', ['src/changed.ts']);
    const hot = res.callers.filter((c) => c.viaSymbol === 'hot');
    expect(hot).toHaveLength(MAX_CALLERS_PER_SYMBOL);
    expect(hot.some((c) => c.file === 'src/low.ts')).toBe(false);
    expect(hot.some((c) => c.file === 'src/z.ts')).toBe(false);
    const tied = hot.filter((c) => c.rank === 0.5).map((c) => `${c.file}:${c.line}`);
    expect(tied).toEqual(['src/b.ts:2', 'src/c.ts:9']);
  });

  it('drops a caller in the file that declares the symbol', async () => {
    const callers: CallerRow[] = [
      { fromPath: 'src/changed.ts', toSymbol: 'hot', line: 4, rank: 0.9 },
      { fromPath: 'src/other.ts', toSymbol: 'hot', line: 4, rank: 0.2 },
    ];
    const { svc } = build({ declared, callers });
    const res = await svc.getBlastRadius('r1', ['src/changed.ts']);
    expect(res.callers.map((c) => c.file)).toEqual(['src/other.ts']);
  });

  it('allowFallback false never reads the clone', async () => {
    const noIndex = build({ state: null });
    const res = await noIndex.svc.getBlastRadius('r1', ['src/changed.ts'], { allowFallback: false });
    expect(res).toMatchObject({ degraded: true, reason: 'no_data', callers: [], changedSymbols: [] });

    const off = build({ flag: false });
    const offRes = await off.svc.getBlastRadius('r1', ['src/changed.ts'], { allowFallback: false });
    expect(offRes).toMatchObject({ degraded: true, reason: 'flag_off' });

    for (const { spies } of [noIndex, off]) {
      expect(spies.getRepoBasics).not.toHaveBeenCalled();
      expect(spies.symbols).not.toHaveBeenCalled();
      expect(spies.extractEndpoints).not.toHaveBeenCalled();
    }
  });

  it('allowFallback false with no changed files is empty and not degraded', async () => {
    const { svc, spies } = build({ declared, callers: [] });
    const res = await svc.getBlastRadius('r1', [], { allowFallback: false });
    expect(res).toMatchObject({ degraded: false, callers: [], changedSymbols: [], impactedEndpoints: [] });
    expect(res.reason).toBeUndefined();
    expect(res.limits).toEqual(LIMITS);
    expect(spies.getRepoBasics).not.toHaveBeenCalled();
  });

  it('every result carries limits from constants', async () => {
    const persistent = await build({ declared, callers: [] }).svc.getBlastRadius('r1', ['src/changed.ts']);
    expect(persistent.limits).toEqual(LIMITS);

    const degraded = await build({ state: null }).svc.getBlastRadius('r1', ['src/changed.ts'], {
      allowFallback: false,
    });
    expect(degraded.limits).toEqual(LIMITS);

    // Fallback path: no persistent index, clone missing -> empty degraded result.
    const fb = build({ state: null });
    (fb.spies.getRepoBasics as unknown as { mockResolvedValue: (v: unknown) => void }).mockResolvedValue(null);
    const fallback = await fb.svc.getBlastRadius('r1', ['src/changed.ts']);
    expect(fallback.limits).toEqual(LIMITS);
  });
});
