/**
 * GET /pulls/:id/blast against a real Postgres (Testcontainers). The repo-intel
 * facade is a local fake: this lane checks the route contract, the PR and
 * prior-PR reads, and workspace scoping. No model, no clone.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BlastRadius } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import type { BlastReadOptions, RepoIntel } from '../src/modules/repo-intel/types.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

type Db = PgFixture['handle']['db'];

/** The first returned row, or a failed test when the insert returned none. */
function firstRow<T>(rows: T[]): T {
  const [row] = rows;
  if (row === undefined) throw new Error('insert returned no row');
  return row;
}

const CORE = 'src/blastfx/core.ts';
const UTIL = 'src/blastfx/util.ts';
const LIMITS = { maxCallersPerSymbol: 20, bfsDepth: 2 };

const FULL_RESULT = {
  changedSymbols: [{ file: CORE, name: 'blastFxCore', kind: 'function' }],
  callers: [
    // Lives in the declaring file: must be dropped (P2.5).
    { file: CORE, symbol: 'selfCall', viaSymbol: 'blastFxCore', line: 30, rank: 0.99 },
    { file: 'src/blastfx/routes.ts', symbol: 'handler', viaSymbol: 'blastFxCore', line: 12, rank: 0.8 },
    { file: 'src/blastfx/jobs.ts', symbol: 'nightly', viaSymbol: 'blastFxCore', line: 5, rank: 0.4 },
  ],
  impactedEndpoints: ['GET /blastfx'],
  factsByFile: {
    'src/blastfx/routes.ts': { endpoints: ['GET /blastfx'], crons: [] },
    'src/blastfx/jobs.ts': { endpoints: [], crons: ['0 3 * * *'] },
  },
  limits: LIMITS,
};

const DEGRADED_RESULT = {
  changedSymbols: [],
  callers: [],
  impactedEndpoints: [],
  degraded: true,
  reason: 'no_data' as const,
  limits: LIMITS,
};

interface FakeOpts {
  status?: 'full' | 'partial' | 'degraded' | 'failed';
  result?: typeof FULL_RESULT | typeof DEGRADED_RESULT;
  throwOnBlast?: boolean;
}

/** A RepoIntel fake that records the options the route passes to `getBlastRadius`. */
function fakeRepoIntel(opts: FakeOpts = {}) {
  const received: Array<BlastReadOptions | undefined> = [];
  const fake = {
    getIndexState: async () => ({
      repoId: 'x',
      status: opts.status ?? 'full',
      filesIndexed: 1,
      filesSkipped: 0,
      durationMs: 1,
      lastIndexedSha: 'a1b2c3d',
      indexerVersion: 1,
      updatedAt: new Date('2020-01-01T00:00:00Z'),
    }),
    getBlastRadius: async (_repo: string, _files: string[], o?: BlastReadOptions) => {
      received.push(o);
      if (opts.throwOnBlast) throw new Error('index tables unreadable');
      return opts.result ?? FULL_RESULT;
    },
  } as unknown as RepoIntel;
  return { fake, received };
}

let seq = 0;
async function setupRepo(db: Db, workspaceId: string) {
  const name = `blastfx-${seq++}`;
  return firstRow(
    await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'blastfx-org', name, fullName: `blastfx-org/${name}` })
      .returning(),
  );
}

async function addPr(
  db: Db,
  workspaceId: string,
  repoId: string,
  files: string[],
  dates: { openedAt?: Date | null; updatedAt?: Date | null } = {},
) {
  const number = 5000 + seq++;
  const pr = firstRow(
    await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number,
        title: `blastfx pr ${number}`,
        author: 'blastfx-author',
        branch: 'feat/blastfx',
        base: 'main',
        headSha: 'cafe',
        status: 'open',
        openedAt: dates.openedAt ?? null,
        updatedAt: dates.updatedAt ?? null,
      })
      .returning(),
  );
  if (files.length > 0) {
    await db.insert(t.prFiles).values(files.map((path) => ({ prId: pr.id, path })));
  }
  return pr;
}

d('GET /pulls/:id/blast (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    workspaceId = firstRow(await pg.handle.db.select().from(t.workspaces)).id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  const app = (repoIntel: RepoIntel) =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { github: new MockGitHubClient({ pulls: [] }), repoIntel },
    });

  it('returns a strict-valid body with grouped callers, endpoints and crons, and no self-file caller', async () => {
    const db = pg.handle.db;
    const repo = await setupRepo(db, workspaceId);
    const pr = await addPr(db, workspaceId, repo.id, [CORE, UTIL]);
    const { fake, received } = fakeRepoIntel();

    const res = await (await app(fake)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadius.strict().parse(res.json());
    expect(body.downstream).toHaveLength(1);
    const group = body.downstream[0];
    expect(group?.symbol).toBe('blastFxCore');
    expect(group?.callers.map((c) => `${c.file}:${c.line}`)).toEqual([
      'src/blastfx/routes.ts:12',
      'src/blastfx/jobs.ts:5',
    ]);
    expect(group?.endpoints_affected).toEqual(['GET /blastfx']);
    expect(group?.crons_affected).toEqual(['0 3 * * *']);
    expect(body).toMatchObject({
      degraded: false,
      reason: null,
      index_status: 'full',
      indexed_sha: 'a1b2c3d',
      summary: '1 symbols · 2 callers · 1 endpoints · 1 crons',
      limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    });
    expect(received).toEqual([{ allowFallback: false }]);
  });

  it('lists only overlapping prior PRs of the same repo and workspace, newest first', async () => {
    const db = pg.handle.db;
    const repo = await setupRepo(db, workspaceId);
    const otherRepo = await setupRepo(db, workspaceId);
    const otherWs = firstRow(
      await db.insert(t.workspaces).values({ name: 'blastfx-foreign' }).returning(),
    );

    const pr = await addPr(db, workspaceId, repo.id, [CORE, UTIL]);
    const newer = await addPr(db, workspaceId, repo.id, [UTIL, CORE, 'README.md'], {
      openedAt: new Date('2020-01-01T00:00:00Z'),
      updatedAt: new Date('2020-03-01T00:00:00Z'),
    });
    // updated_at is null: the open date stands in (D5).
    const older = await addPr(db, workspaceId, repo.id, [CORE], {
      openedAt: new Date('2020-02-01T00:00:00Z'),
    });
    // No dates at all: sorts last (nulls last) and has an empty merged_at.
    const undated = await addPr(db, workspaceId, repo.id, [UTIL]);
    await addPr(db, workspaceId, repo.id, ['src/blastfx/unrelated.ts']);
    await addPr(db, workspaceId, otherRepo.id, [CORE]);
    // Inconsistent row: another workspace, same repo id, overlapping file.
    await addPr(db, otherWs.id, repo.id, [CORE], { updatedAt: new Date('2020-06-01T00:00:00Z') });
    const { fake } = fakeRepoIntel();

    const res = await (await app(fake)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadius.strict().parse(res.json());
    const numbers = [newer, older, undated].map((p) => p.number);
    expect(body.history.map((h) => h.pr_number)).toEqual(numbers);
    expect(body.history[0]).toMatchObject({
      files_overlap: [CORE, UTIL],
      merged_at: '2020-03-01T00:00:00.000Z',
      notes: '',
    });
    expect(body.history[1]).toMatchObject({
      files_overlap: [CORE],
      merged_at: '2020-02-01T00:00:00.000Z',
    });
    expect(body.history[2]).toMatchObject({ files_overlap: [UTIL], merged_at: '' });
  });

  it('answers a degraded index with no_data, an empty map, and never asks for the clone fallback', async () => {
    const db = pg.handle.db;
    const repo = await setupRepo(db, workspaceId);
    const pr = await addPr(db, workspaceId, repo.id, [CORE]);
    const { fake, received } = fakeRepoIntel({ status: 'degraded', result: DEGRADED_RESULT });

    const res = await (await app(fake)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadius.strict().parse(res.json());
    expect(body).toMatchObject({ degraded: true, reason: 'no_data', index_status: 'degraded' });
    expect(body.downstream).toEqual([]);
    expect(received).toEqual([{ allowFallback: false }]);
  });

  it('answers a PR with no stored files on a full index as not degraded', async () => {
    const db = pg.handle.db;
    const repo = await setupRepo(db, workspaceId);
    const pr = await addPr(db, workspaceId, repo.id, []);
    // The real facade decides the empty-files answer; only the index state is faked.
    const real = new RepoIntelService({ config: { repoIntelEnabled: true }, db } as never);
    const { fake } = fakeRepoIntel({ status: 'full' });
    const hybrid = {
      getIndexState: fake.getIndexState.bind(fake),
      getBlastRadius: real.getBlastRadius.bind(real),
    } as unknown as RepoIntel;

    const res = await (await app(hybrid)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadius.strict().parse(res.json());
    expect(body).toMatchObject({ degraded: false, index_status: 'full' });
    expect(body.reason).toBeNull();
    expect(body.downstream).toEqual([]);
  });

  it('answers 200 with read_error when the facade throws', async () => {
    const db = pg.handle.db;
    const repo = await setupRepo(db, workspaceId);
    const pr = await addPr(db, workspaceId, repo.id, [CORE]);
    const { fake } = fakeRepoIntel({ throwOnBlast: true });

    const res = await (await app(fake)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadius.strict().parse(res.json());
    expect(body).toMatchObject({ degraded: true, reason: 'read_error', downstream: [] });
  });

  it('answers 404 for a pull request of another workspace without reading the index', async () => {
    const db = pg.handle.db;
    const otherWs = firstRow(
      await db.insert(t.workspaces).values({ name: 'blastfx-other' }).returning(),
    );
    const repo = await setupRepo(db, otherWs.id);
    const pr = await addPr(db, otherWs.id, repo.id, [CORE]);
    const { fake, received } = fakeRepoIntel();

    const res = await (await app(fake)).inject({ method: 'GET', url: `/pulls/${pr.id}/blast` });

    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: expect.objectContaining({ code: 'not_found' }) });
    expect(received).toEqual([]);
  });

  it('answers 404 for an unknown pull request id', async () => {
    const { fake } = fakeRepoIntel();
    const res = await (await app(fake)).inject({
      method: 'GET',
      url: `/pulls/${randomUUID()}/blast`,
    });
    expect(res.statusCode).toBe(404);
  });
});
