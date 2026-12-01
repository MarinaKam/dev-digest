/**
 * GET /pulls/:id/smart-diff against a real Postgres (Testcontainers). Checks
 * the grouping before any review, the "latest review per agent, not dismissed"
 * rule for finding_lines, and workspace scoping. No model is involved.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SmartDiff } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { SmartDiffRepository } from '../src/modules/smart-diff/repository.js';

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

let seq = 0;
async function setupPr(db: Db, workspaceId: string) {
  const name = `smartdiff-${seq++}`;
  const repo = firstRow(
    await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'smartdiff-org', name, fullName: `smartdiff-org/${name}` })
      .returning(),
  );
  const pr = firstRow(
    await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo.id,
      number: 900 + seq,
      title: 'smartdiff fixture',
      author: 'smartdiff-author',
      branch: 'feat/smartdiff',
      base: 'main',
      headSha: 'cafe',
      additions: 0,
      deletions: 0,
      filesCount: 5,
      status: 'open',
    })
    .returning(),
  );
  await db.insert(t.prFiles).values([
    { prId: pr.id, path: 'src/core.ts', additions: 10, deletions: 2 },
    { prId: pr.id, path: 'src/a.test.ts', additions: 5, deletions: 0 },
    { prId: pr.id, path: 'tsconfig.json', additions: 1, deletions: 1 },
    { prId: pr.id, path: 'README.md', additions: 3, deletions: 0 },
    { prId: pr.id, path: 'pnpm-lock.yaml', additions: 40, deletions: 8 },
  ]);
  return pr;
}

async function addReview(
  db: Db,
  workspaceId: string,
  prId: string,
  agentId: string | null,
  createdAt: Date,
  findings: { file: string; line: number; dismissed?: boolean }[],
  kind: 'review' | 'summary' = 'review',
) {
  const review = firstRow(
    await db
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind, createdAt })
      .returning(),
  );
  await db.insert(t.findings).values(
    findings.map((f) => ({
      reviewId: review.id,
      file: f.file,
      startLine: f.line,
      endLine: f.line,
      severity: 'WARNING',
      category: 'bug',
      title: `smartdiff finding ${f.file}:${f.line}`,
      rationale: 'fixture',
      confidence: 0.9,
      dismissedAt: f.dismissed ? new Date('2026-01-03T00:00:00Z') : null,
    })),
  );
}

const linesOf = (body: SmartDiff) =>
  Object.fromEntries(body.groups.flatMap((g) => g.files.map((f) => [f.path, f.finding_lines])));

d('GET /pulls/:id/smart-diff (Testcontainers pg)', () => {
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

  const app = () =>
    buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: { github: new MockGitHubClient({ pulls: [] }) },
    });

  it('groups the files by role before any review, with no finding lines', async () => {
    const pr = await setupPr(pg.handle.db, workspaceId);
    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });

    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
    const paths = Object.fromEntries(body.groups.map((g) => [g.role, g.files.map((f) => f.path)]));
    expect(paths).toEqual({
      core: ['src/core.ts'],
      tests: ['src/a.test.ts'],
      wiring: ['tsconfig.json'],
      docs: ['README.md'],
      boilerplate: ['pnpm-lock.yaml'],
    });
    expect(Object.values(linesOf(body)).every((lines) => lines.length === 0)).toBe(true);
    expect(body.split_suggestion).toEqual({ too_big: false, total_lines: 70, proposed_splits: [] });
  });

  it('marks lines of the latest review of each agent, without dismissed findings', async () => {
    const db = pg.handle.db;
    const pr = await setupPr(db, workspaceId);
    const agentA = randomUUID();
    const agentB = randomUUID();

    // Superseded review of agent A: its lines must not appear.
    await addReview(db, workspaceId, pr.id, agentA, new Date('2026-01-01T00:00:00Z'), [
      { file: 'src/core.ts', line: 5 },
      { file: 'tsconfig.json', line: 1 },
    ]);
    // Latest review of agent A: duplicate line, a dismissed line, an unknown file.
    await addReview(db, workspaceId, pr.id, agentA, new Date('2026-01-02T00:00:00Z'), [
      { file: 'src/core.ts', line: 20 },
      { file: 'src/core.ts', line: 20 },
      { file: 'src/core.ts', line: 3 },
      { file: 'src/core.ts', line: 99, dismissed: true },
      { file: 'src/ghost.ts', line: 1 },
    ]);
    // Only review of agent B.
    await addReview(db, workspaceId, pr.id, agentB, new Date('2026-01-01T12:00:00Z'), [
      { file: 'src/core.ts', line: 10 },
      { file: 'src/core.ts', line: 3 },
      { file: 'src/a.test.ts', line: 7 },
    ]);

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(200);
    const body = SmartDiff.parse(res.json());
    expect(linesOf(body)).toEqual({
      'src/core.ts': [3, 10, 20],
      'src/a.test.ts': [7],
      'tsconfig.json': [],
      'README.md': [],
      'pnpm-lock.yaml': [],
    });
  });

  it('ignores summary reviews and treats reviews without an agent as one agent', async () => {
    const db = pg.handle.db;
    const pr = await setupPr(db, workspaceId);

    await addReview(db, workspaceId, pr.id, null, new Date('2026-01-01T00:00:00Z'), [
      { file: 'src/core.ts', line: 1 },
    ]);
    await addReview(db, workspaceId, pr.id, null, new Date('2026-01-02T00:00:00Z'), [
      { file: 'src/core.ts', line: 2 },
    ]);
    await addReview(
      db,
      workspaceId,
      pr.id,
      randomUUID(),
      new Date('2026-01-03T00:00:00Z'),
      [{ file: 'README.md', line: 9 }],
      'summary',
    );

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    const lines = linesOf(SmartDiff.parse(res.json()));
    expect(lines['src/core.ts']).toEqual([2]);
    expect(lines['README.md']).toEqual([]);
  });

  it('never reads a review row of another workspace, even one that points at this PR', async () => {
    const db = pg.handle.db;
    const pr = await setupPr(db, workspaceId);
    const otherWs = firstRow(
      await db.insert(t.workspaces).values({ name: 'smartdiff-foreign' }).returning(),
    );
    const agent = randomUUID();

    await addReview(db, workspaceId, pr.id, agent, new Date('2026-01-01T00:00:00Z'), [
      { file: 'src/core.ts', line: 4 },
    ]);
    // Inconsistent row: this PR's id under another workspace, and newer for the
    // same agent. It must neither add its line nor supersede the real review.
    await addReview(db, otherWs.id, pr.id, agent, new Date('2026-01-05T00:00:00Z'), [
      { file: 'src/core.ts', line: 77 },
    ]);

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(linesOf(SmartDiff.parse(res.json()))['src/core.ts']).toEqual([4]);

    // The repository itself returns nothing for the wrong workspace.
    const repo = new SmartDiffRepository(db);
    expect(await repo.findPull(otherWs.id, pr.id)).toBeUndefined();
    expect(await repo.listFiles(otherWs.id, pr.id)).toEqual([]);
    expect(await repo.listFindingLines(workspaceId, pr.id)).toEqual([
      { file: 'src/core.ts', startLine: 4 },
    ]);
  });

  it('never reads a review of another pull request of the same workspace', async () => {
    const db = pg.handle.db;
    const prA = await setupPr(db, workspaceId);
    const prB = await setupPr(db, workspaceId);
    await addReview(db, workspaceId, prB.id, randomUUID(), new Date('2026-01-01T00:00:00Z'), [
      { file: 'src/core.ts', line: 12 },
    ]);

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${prA.id}/smart-diff` });
    expect(linesOf(SmartDiff.parse(res.json()))['src/core.ts']).toEqual([]);
    expect(await new SmartDiffRepository(db).listFindingLines(workspaceId, prA.id)).toEqual([]);
  });

  it('answers 404 for a pull request of another workspace', async () => {
    const db = pg.handle.db;
    const otherWs = firstRow(
      await db.insert(t.workspaces).values({ name: 'smartdiff-other' }).returning(),
    );
    const pr = await setupPr(db, otherWs.id);

    const res = await (await app()).inject({ method: 'GET', url: `/pulls/${pr.id}/smart-diff` });
    expect(res.statusCode).toBe(404);
  });

  it('answers 404 for an unknown pull request id', async () => {
    const res = await (await app()).inject({
      method: 'GET',
      url: `/pulls/${randomUUID()}/smart-diff`,
    });
    expect(res.statusCode).toBe(404);
  });
});
