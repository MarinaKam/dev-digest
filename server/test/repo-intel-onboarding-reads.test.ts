/**
 * Facade reads for the onboarding generator: `getRankedFiles`, `getRepoFacts`
 * and the extra `IndexState` fields. No Postgres: the service's repository is
 * patched, `tryGetIndexState` runs over a fake query chain, and the clone
 * reader is mocked so the test sees exactly which paths are read.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const readHead = vi.fn();
vi.mock('../src/platform/clone-files.js', () => ({
  readCloneFile: vi.fn(async () => {
    throw new Error('not used');
  }),
  readCloneFileHead: (...args: unknown[]) => readHead(...args),
}));

import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import { RepoIntelRepository } from '../src/modules/repo-intel/repository.js';
import {
  REPO_FACTS_MANIFESTS,
  REPO_FACTS_MAX_COMMANDS,
  REPO_FACTS_MAX_DEPENDENCIES,
  REPO_FACTS_MAX_FOLDERS,
  REPO_FACTS_MAX_ROUTES,
  REPO_FACTS_MAX_STRING,
} from '../src/modules/repo-intel/constants.js';

const enqueue = vi.fn();

function buildService(opts: { flag?: boolean; repo: Record<string, unknown> }): RepoIntelService {
  const container = {
    config: { repoIntelEnabled: opts.flag ?? true },
    db: {} as never,
    jobs: { enqueue },
  } as never;
  const svc = new RepoIntelService(container);
  (svc as unknown as { repo: Record<string, unknown> }).repo = opts.repo;
  return svc;
}

const basics = { id: 'r1', owner: 'o', name: 'n', defaultBranch: 'main', clonePath: '/clone' };

function rankRow(filePath: string, rank: number) {
  return { filePath, pagerank: rank, hotness: 0, rank, percentile: 50 };
}

beforeEach(() => {
  readHead.mockReset();
  enqueue.mockReset();
});

describe('getRankedFiles', () => {
  it('keeps the repository order (rank DESC, path ASC) and drops junk paths', async () => {
    const getRankedRows = vi.fn(async () => [
      rankRow('src/a.ts', 0.5),
      rankRow('src/a.test.ts', 0.4),
      rankRow('src/b.ts', 0.4),
      rankRow('src/c.ts', 0.4),
      rankRow('db/migrations/001.ts', 0.3),
      rankRow('src/d.ts', 0.1),
    ]);
    const svc = buildService({ repo: { getRankedRows } });
    const rows = await svc.getRankedFiles('r1', 3);
    expect(rows.map((r) => r.path)).toEqual(['src/a.ts', 'src/b.ts', 'src/c.ts']);
    expect(rows[0]).toEqual({ path: 'src/a.ts', pagerank: 0.5, hotness: 0, rank: 0.5, percentile: 50 });
    // over-fetches so the junk filter still yields n
    expect(getRankedRows).toHaveBeenCalledWith('r1', 100);
  });

  it('flag off → [] without reading', async () => {
    const getRankedRows = vi.fn(async () => [rankRow('a.ts', 1)]);
    const svc = buildService({ flag: false, repo: { getRankedRows } });
    await expect(svc.getRankedFiles('r1', 5)).resolves.toEqual([]);
    expect(getRankedRows).not.toHaveBeenCalled();
  });

  it('n <= 0 and an empty rank give []', async () => {
    const svc = buildService({ repo: { getRankedRows: async () => [] } });
    await expect(svc.getRankedFiles('r1', 0)).resolves.toEqual([]);
    await expect(svc.getRankedFiles('r1', 5)).resolves.toEqual([]);
  });
});

describe('getIndexState extra fields', () => {
  function repoWithRow(row: Record<string, unknown> | null): RepoIntelRepository {
    const db = {
      select: () => ({ from: () => ({ where: async () => (row ? [row] : []) }) }),
    };
    return new RepoIntelRepository(db as never);
  }
  const base = {
    repoId: 'r1',
    status: 'partial',
    filesIndexed: 3,
    filesSkipped: 0,
    lastIndexedSha: 'abc',
    indexerVersion: 2,
    updatedAt: new Date(0),
  };

  it('a persisted row has hasState, filesBounded from stats.bounded and a partialReason', async () => {
    const repo = repoWithRow({ ...base, stats: { bounded: 7, softBudgetReached: true } });
    const state = await repo.tryGetIndexState('r1');
    expect(state).toMatchObject({ hasState: true, filesBounded: 7, partialReason: 'soft_budget' });
  });

  it('missing stats.bounded → 0, clean stats → no partialReason', async () => {
    const repo = repoWithRow({ ...base, status: 'full', stats: { parseDegraded: [] } });
    const state = await repo.tryGetIndexState('r1');
    expect(state).toMatchObject({ hasState: true, filesBounded: 0 });
    expect(state?.partialReason).toBeUndefined();
  });

  it('graph_failed, parse_errors and no_files reasons', async () => {
    const reasons = await Promise.all(
      [{ graphFailed: 'x' }, { parseDegraded: [{ file: 'a', reason: 'r' }] }, { reason: 'no_files' }].map(
        async (stats) => (await repoWithRow({ ...base, stats }).tryGetIndexState('r1'))?.partialReason,
      ),
    );
    expect(reasons).toEqual(['graph_failed', 'parse_errors', 'no_files']);
  });

  it('no row → the service fallback has hasState false and filesBounded 0', async () => {
    const svc = buildService({ repo: { tryGetIndexState: async () => null } });
    const state = await svc.getIndexState('r1');
    expect(state).toMatchObject({ hasState: false, filesBounded: 0, degraded: true });
  });
});

describe('getRepoFacts', () => {
  const repoStub = (over: Record<string, unknown> = {}) => ({
    getRepoBasics: async () => basics,
    getIndexedPaths: async () => ['src/a.ts', 'src/modules/x/b.ts', 'lib/c.py'],
    getAllEndpoints: async () => [{ filePath: 'src/routes.ts', endpoints: ['GET /health'] }],
    ...over,
  });

  it('reads only the manifest paths, in order, 64 KB at most, and parses them', async () => {
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ dependencies: { fastify: '1' }, scripts: { dev: 'x' } }),
      Makefile: 'build:\n\tgo build\n',
    };
    readHead.mockImplementation(async (_clone: string, rel: string) => {
      if (rel in files) return files[rel];
      throw new Error('ENOENT');
    });
    const svc = buildService({ repo: repoStub() });
    const facts = await svc.getRepoFacts('r1');

    const readPaths = readHead.mock.calls.map((c) => c[1]);
    expect(readPaths).toEqual([...REPO_FACTS_MANIFESTS]);
    for (const c of readHead.mock.calls) {
      expect(c[0]).toBe('/clone');
      expect(c[2]).toBe(65536);
    }
    expect(facts.manifests).toEqual(['package.json', 'Makefile']);
    expect(facts.dependencies).toEqual(['fastify']);
    expect(facts.commands).toEqual([
      { command: 'npm run dev', source: 'package.json' },
      { command: 'make build', source: 'Makefile' },
    ]);
    expect(facts.languages).toEqual([
      { name: 'TypeScript', files: 2 },
      { name: 'Python', files: 1 },
    ]);
    expect(facts.folders.map((f) => f.path)).toEqual(['lib', 'src', 'src/modules']);
    expect(facts.routes).toEqual([{ route: 'GET /health', file: 'src/routes.ts' }]);
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('stops after 8 existing files', async () => {
    readHead.mockResolvedValue('');
    const svc = buildService({ repo: repoStub() });
    const facts = await svc.getRepoFacts('r1');
    expect(readHead).toHaveBeenCalledTimes(8);
    expect(facts.manifests).toEqual(REPO_FACTS_MANIFESTS.slice(0, 8));
  });

  it('applies the caps to lists and strings', async () => {
    const deps = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`dep${i}`, '1']));
    const scripts = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`s${i}`, 'x']));
    deps['d'.repeat(500)] = '1';
    readHead.mockImplementation(async (_c: string, rel: string) => {
      if (rel === 'package.json') return JSON.stringify({ dependencies: deps, scripts });
      throw new Error('ENOENT');
    });
    const paths = Array.from({ length: 80 }, (_, i) => `f${i}/x.ts`);
    const endpoints = [
      { filePath: `${'p'.repeat(500)}.ts`, endpoints: Array.from({ length: 60 }, (_, i) => `GET /r${i}`) },
    ];
    const svc = buildService({
      repo: repoStub({ getIndexedPaths: async () => paths, getAllEndpoints: async () => endpoints }),
    });
    const facts = await svc.getRepoFacts('r1');
    expect(facts.dependencies).toHaveLength(REPO_FACTS_MAX_DEPENDENCIES);
    expect(facts.commands).toHaveLength(REPO_FACTS_MAX_COMMANDS);
    expect(facts.folders).toHaveLength(REPO_FACTS_MAX_FOLDERS);
    expect(facts.routes).toHaveLength(REPO_FACTS_MAX_ROUTES);
    expect(facts.routes[0]?.file.length).toBe(REPO_FACTS_MAX_STRING);
  });

  it('caps a long dependency name', async () => {
    readHead.mockImplementation(async (_c: string, rel: string) => {
      if (rel === 'package.json') return JSON.stringify({ dependencies: { ['d'.repeat(500)]: '1' } });
      throw new Error('ENOENT');
    });
    const facts = await buildService({ repo: repoStub() }).getRepoFacts('r1');
    expect(facts.dependencies[0]?.length).toBe(REPO_FACTS_MAX_STRING);
  });

  it('flag off, or no clone → empty lists, no reads', async () => {
    const empty = { languages: [], manifests: [], dependencies: [], folders: [], commands: [], routes: [] };
    await expect(buildService({ flag: false, repo: repoStub() }).getRepoFacts('r1')).resolves.toEqual(empty);
    const noClone = buildService({ repo: repoStub({ getRepoBasics: async () => ({ ...basics, clonePath: null }) }) });
    await expect(noClone.getRepoFacts('r1')).resolves.toEqual(empty);
    expect(readHead).not.toHaveBeenCalled();
  });

  it('never throws: a failing repository read gives empty lists', async () => {
    readHead.mockRejectedValue(new Error('ENOENT'));
    const svc = buildService({
      repo: repoStub({
        getIndexedPaths: async () => {
          throw new Error('db down');
        },
      }),
    });
    await expect(svc.getRepoFacts('r1')).resolves.toEqual({
      languages: [],
      manifests: [],
      dependencies: [],
      folders: [],
      commands: [],
      routes: [],
    });
  });
});
