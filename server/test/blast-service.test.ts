import { describe, expect, it, vi } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { BlastService } from '../src/modules/blast/service.js';
import { NotFoundError } from '../src/platform/errors.js';

/**
 * BlastService with no database and no app: the repository is patched and the
 * repo-intel facade is a local fake. The container exposes `llm`, `codeIndex`
 * and `sourceParser` as getters that throw, so any use of a model or of the
 * clone fails the test (P2.1, P2.4, D12).
 */

const PULL = { id: 'pr-1', repoId: 'repo-1', number: 7 };
const PATHS = ['src/changed.ts'];

const SOURCE = {
  changedSymbols: [{ file: 'src/changed.ts', name: 'hot', kind: 'function' }],
  callers: [
    { file: 'src/a.ts', symbol: 'useHot', viaSymbol: 'hot', line: 4, rank: 0.9 },
    { file: 'src/b.ts', symbol: 'alsoHot', viaSymbol: 'hot', line: 9, rank: 0.5 },
  ],
  impactedEndpoints: ['GET /a'],
  factsByFile: { 'src/a.ts': { endpoints: ['GET /a'], crons: [] } },
  limits: { maxCallersPerSymbol: 20, bfsDepth: 2 },
};

type IndexStatus = 'full' | 'partial' | 'degraded' | 'failed';

function indexState(status: IndexStatus, extra: Record<string, unknown> = {}) {
  return { status, lastIndexedSha: 'abc1234', ...extra };
}

function build(opts: {
  index?: ReturnType<typeof indexState>;
  blast?: () => Promise<unknown>;
  state?: () => Promise<unknown>;
  pull?: typeof PULL | undefined;
}) {
  const getBlastRadius = vi.fn(opts.blast ?? (async () => SOURCE));
  const getIndexState = vi.fn(opts.state ?? (async () => opts.index ?? indexState('full')));
  const repoIntel = { getBlastRadius, getIndexState };
  const container = {
    db: {},
    repoIntel,
    get llm(): never {
      throw new Error('blast must not use a model');
    },
    get codeIndex(): never {
      throw new Error('blast must not read the clone');
    },
    get sourceParser(): never {
      throw new Error('blast must not re-parse');
    },
  } as never;
  const svc = new BlastService(container);
  const repo = {
    findPull: vi.fn(async () => ('pull' in opts ? opts.pull : PULL)),
    listChangedPaths: vi.fn(async () => PATHS),
    listPriorPulls: vi.fn(async () => [
      {
        number: 3,
        title: 'older',
        author: 'someone',
        updatedAt: new Date('2020-01-02T00:00:00Z'),
        openedAt: null,
        overlap: PATHS,
      },
    ]),
  };
  (svc as unknown as { repo: unknown }).repo = repo;
  return { svc, getBlastRadius, getIndexState, repo };
}

function recorder() {
  const calls = { info: [] as unknown[][], warn: [] as unknown[][] };
  const log = {
    info: (...args: unknown[]) => void calls.info.push(args),
    warn: (...args: unknown[]) => void calls.warn.push(args),
    error: () => undefined,
    debug: () => undefined,
  };
  return { log, calls };
}

describe('BlastService.get', () => {
  it('logs once that the blast was read from the index, with the index status and sha', async () => {
    const { svc } = build({});
    const { log, calls } = recorder();

    const res = await svc.get('ws-1', PULL.id, log);

    expect(calls.warn).toEqual([]);
    expect(calls.info).toHaveLength(1);
    const [obj, msg] = calls.info[0] as [Record<string, unknown>, string];
    expect(msg).toContain('read from the ready index');
    expect(obj).toMatchObject({ index_status: 'full', indexed_sha: 'abc1234', degraded: false });
    expect(obj).toMatchObject({ source: 'repo-intel-index', reparsed: false });
    // The body is a valid, strict contract response with the mapped callers and history.
    const body = BlastRadius.strict().parse(res);
    expect(body.downstream[0]?.callers.map((c) => c.file)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(body.history.map((h) => h.pr_number)).toEqual([3]);
  });

  it('reads the facade once, for the changed paths, with the clone fallback off', async () => {
    const { svc, getBlastRadius, repo } = build({});

    await svc.get('ws-1', PULL.id, recorder().log);

    expect(getBlastRadius).toHaveBeenCalledTimes(1);
    expect(getBlastRadius).toHaveBeenCalledWith('repo-1', PATHS, { allowFallback: false });
    // Workspace scoping reaches every read.
    expect(repo.findPull).toHaveBeenCalledWith('ws-1', PULL.id);
    expect(repo.listChangedPaths).toHaveBeenCalledWith('ws-1', PULL.id);
  });

  it.each([
    ['partial', 'index_partial'],
    ['failed', 'index_failed'],
  ] as const)('marks a %s index degraded with reason %s', async (status, reason) => {
    const { svc } = build({ index: indexState(status) });

    const res = await svc.get('ws-1', PULL.id, recorder().log);

    expect(res).toMatchObject({ degraded: true, reason, index_status: status });
  });

  it('marks a clean index not degraded', async () => {
    const { svc } = build({});
    const res = await svc.get('ws-1', PULL.id, recorder().log);
    expect(res).toMatchObject({ degraded: false, reason: null, index_status: 'full' });
  });

  it.each([
    ['getBlastRadius', { blast: async () => Promise.reject(new Error('db down')) }],
    ['getIndexState', { state: async () => Promise.reject(new Error('db down')) }],
  ] as const)('degrades to read_error and warns when %s throws', async (_name, opts) => {
    const { svc } = build(opts);
    const { log, calls } = recorder();

    const res = await svc.get('ws-1', PULL.id, log);

    expect(res).toMatchObject({
      degraded: true,
      reason: 'read_error',
      index_status: 'degraded',
      indexed_sha: null,
      changed_symbols: [],
      downstream: [],
    });
    BlastRadius.strict().parse(res);
    expect(calls.warn).toHaveLength(1);
    expect(JSON.stringify(calls.warn[0])).toContain('db down');
  });

  it('throws NotFoundError for a pull request outside the workspace, before any index read', async () => {
    const { svc, getBlastRadius, getIndexState } = build({ pull: undefined });

    await expect(svc.get('ws-1', 'missing', recorder().log)).rejects.toBeInstanceOf(NotFoundError);
    expect(getBlastRadius).not.toHaveBeenCalled();
    expect(getIndexState).not.toHaveBeenCalled();
  });
});
