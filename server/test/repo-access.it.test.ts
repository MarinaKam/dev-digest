import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Repo } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

// A fake token: only its shape is real.
const FAKE_TOKEN = 'github_pat_TEST5555555555555555555555_fake';
const GIT_403 =
  "remote: Write access to repository not granted.\nfatal: unable to access 'https://github.com/acme/private.git/': The requested URL returned error: 403";

function githubFailingWith(status: number): MockGitHubClient {
  const gh = new MockGitHubClient();
  gh.listPullRequests = async () => {
    throw Object.assign(new Error(`GitHub said ${status}`), { status });
  };
  return gh;
}

/** Spec 005: the repo DTO says whether GitHub can be reached for the repo, and why not. */
d('repo access problems on the repo DTO', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    if (!ws) throw new Error('seed did not create a workspace');
    workspaceId = ws.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp(github: MockGitHubClient = new MockGitHubClient({ pulls: [] })) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github, git: new MockGitClient() },
    });
  }

  async function insertRepo() {
    const name = `access-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    if (!repo) throw new Error('repo insert returned no row');
    return repo;
  }

  async function insertCloneJob(
    repoId: string,
    status: 'queued' | 'running' | 'done' | 'failed',
    scheduledAt: Date,
    error: string | null = null,
  ) {
    await pg.handle.db.insert(t.jobs).values({
      workspaceId,
      kind: 'clone',
      payload: { repoId, owner: 'acme', name: 'x', url: 'https://github.com/acme/x.git' },
      status,
      scheduledAt,
      finishedAt: status === 'done' || status === 'failed' ? scheduledAt : null,
      error,
    });
  }

  async function listRepos(app: Awaited<ReturnType<typeof makeApp>>) {
    const res = await app.inject({ method: 'GET', url: '/repos' });
    expect(res.statusCode).toBe(200);
    return { raw: res.body, repos: res.json() as Repo[] };
  }

  it('a repo whose latest clone failed with git 403 reports no_access and no git output', async () => {
    const app = await makeApp();
    const repo = await insertRepo();
    await insertCloneJob(
      repo.id,
      'failed',
      new Date('2026-11-28T10:00:00.000Z'),
      `${GIT_403}\nhttps://x-access-token:${FAKE_TOKEN}@github.com`,
    );

    const { raw, repos } = await listRepos(app);

    expect(repos.find((r) => r.id === repo.id)).toMatchObject({
      clone_status: 'failed',
      access_problem: { code: 'no_access', source: 'clone', at: '2026-11-28T10:00:00.000Z' },
    });
    expect(raw).not.toContain(FAKE_TOKEN);
    expect(raw).not.toContain('Write access');
    expect(raw).not.toContain('x-access-token');
    await app.close();
  });

  it('only the latest clone job counts', async () => {
    const app = await makeApp();
    const repo = await insertRepo();
    await insertCloneJob(repo.id, 'failed', new Date('2026-11-28T10:00:00.000Z'), GIT_403);
    await insertCloneJob(repo.id, 'running', new Date('2026-11-28T10:05:00.000Z'));

    const { repos } = await listRepos(app);

    expect(repos.find((r) => r.id === repo.id)).toMatchObject({
      clone_status: 'cloning',
      access_problem: null,
    });
    await app.close();
  });

  it('a repo with no clone job and no clone is none, without a problem', async () => {
    const app = await makeApp();
    const repo = await insertRepo();

    const { repos } = await listRepos(app);

    expect(repos.find((r) => r.id === repo.id)).toMatchObject({
      clone_status: 'none',
      access_problem: null,
    });
    await app.close();
  });

  it('a PR sync that GitHub answers 404 keeps the PR list contract and marks the repo', async () => {
    const failing = await makeApp(githubFailingWith(404));
    const repo = await insertRepo();

    const pulls = await failing.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

    expect(pulls.statusCode).toBe(200);
    expect(pulls.json()).toEqual([]);
    const { repos } = await listRepos(failing);
    expect(repos.find((r) => r.id === repo.id)?.access_problem).toMatchObject({
      code: 'not_found',
      source: 'pr_sync',
    });
    await failing.close();

    // A sync that works again clears it.
    const working = await makeApp();
    await working.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
    const after = await listRepos(working);
    expect(after.repos.find((r) => r.id === repo.id)?.access_problem).toBeNull();
    await working.close();
  });

  it('a 401 on the PR sync is auth_failed', async () => {
    const app = await makeApp(githubFailingWith(401));
    const repo = await insertRepo();

    await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

    const { repos } = await listRepos(app);
    expect(repos.find((r) => r.id === repo.id)?.access_problem?.code).toBe('auth_failed');
    await app.close();
  });

  it('a retry that clones clears the clone problem', async () => {
    const app = await makeApp();
    const repo = await insertRepo();
    // Older than any job the refresh enqueues now.
    await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);

    const res = await app.inject({ method: 'POST', url: `/repos/${repo.id}/refresh` });
    expect(res.statusCode).toBe(200);
    await app.container.jobs.onIdle();

    const { repos } = await listRepos(app);
    expect(repos.find((r) => r.id === repo.id)).toMatchObject({
      clone_status: 'ready',
      access_problem: null,
    });
    await app.close();
  });
});
