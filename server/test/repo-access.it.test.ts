import { describe, it, expect, beforeAll, afterAll } from 'vitest';
// The responses are parsed with the same strict contracts the web app's test fixtures use.
import { ApiErrorBody, PrMeta, Repo, RepoAccessProblem } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { sql } from 'drizzle-orm';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import type { CloneOptions } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

// A fake token: only its shape is real.
const FAKE_TOKEN = 'github_pat_TEST5555555555555555555555_fake';
const GIT_403 =
  "remote: Write access to repository not granted.\nfatal: unable to access 'https://github.com/acme/private.git/': The requested URL returned error: 403";

const GIT_404 =
  "remote: Repository not found.\nfatal: repository 'https://github.com/acme/private.git/' not found";
const GIT_NETWORK =
  "fatal: unable to access 'https://github.com/acme/private.git/': Could not resolve host: github.com";

/** A git client whose clone waits until the test lets it finish, or fails with `error`. */
class GatedGitClient extends MockGitClient {
  private release!: () => void;
  private gate = new Promise<void>((resolve) => {
    this.release = resolve;
  });

  constructor(private error?: string) {
    super();
  }

  open(): void {
    this.release();
  }

  override async clone(repo: { owner: string; name: string }, url: string, opts?: CloneOptions) {
    await this.gate;
    if (this.error) throw new Error(this.error);
    return super.clone(repo, url, opts);
  }
}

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

  function makeApp(
    github: MockGitHubClient = new MockGitHubClient({ pulls: [] }),
    git: MockGitClient = new MockGitClient(),
  ) {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { github, git },
    });
  }

  async function cloneJobCount(repoId: string): Promise<number> {
    const rows = await pg.handle.db.execute<{ count: number }>(
      sql`select count(*)::int as count from jobs where kind = 'clone' and payload->>'repoId' = ${repoId}`,
    );
    return Number([...rows][0]?.count ?? 0);
  }

  async function latestCloneTrigger(repoId: string): Promise<string | null> {
    const rows = await pg.handle.db.execute<{ trigger: string | null }>(
      sql`select payload->>'trigger' as trigger from jobs where kind = 'clone' and payload->>'repoId' = ${repoId} order by scheduled_at desc limit 1`,
    );
    return [...rows][0]?.trigger ?? null;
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
    return { raw: res.body, repos: Repo.strict().array().parse(res.json()) };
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

  async function insertPull(repoId: string) {
    await pg.handle.db.insert(t.pullRequests).values({
      workspaceId,
      repoId,
      number: 7,
      title: 'Stored title',
      author: 'author',
      branch: 'feat/x',
      base: 'main',
      headSha: 'deadbeef',
      status: 'open',
    });
  }

  async function storedPullCount(repoId: string): Promise<number> {
    const rows = await pg.handle.db.execute<{ count: number }>(
      sql`select count(*)::int as count from pull_requests where repo_id = ${repoId}`,
    );
    return Number([...rows][0]?.count ?? 0);
  }

  async function syncProblemOf(repoId: string) {
    const [row] = await pg.handle.db
      .select({ code: t.repos.syncProblem, at: t.repos.syncProblemAt })
      .from(t.repos)
      .where(sql`${t.repos.id} = ${repoId}`);
    return row;
  }

  // Spec 005, rule 8: one response decides between the banner and the list.
  it.each([
    [404, 'not_found'],
    [403, 'no_access'],
    [401, 'auth_failed'],
  ] as const)(
    'a PR sync that GitHub answers %i lists nothing and says %s, and keeps the stored PRs',
    async (status, code) => {
      const app = await makeApp(githubFailingWith(status));
      const repo = await insertRepo();
      await insertPull(repo.id);

      const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

      expect(res.statusCode).toBe(424);
      const body = ApiErrorBody.parse(res.json());
      expect(body.error.code).toBe('repo_access_problem');
      expect(RepoAccessProblem.strict().parse(body.error.details)).toEqual({
        code,
        source: 'pr_sync',
        at: expect.any(String),
      });
      expect(res.body).not.toContain('Stored title');
      expect(res.body).not.toContain(`GitHub said ${status}`);
      expect(await storedPullCount(repo.id)).toBe(1);
      const recorded = await syncProblemOf(repo.id);
      expect(recorded?.code).toBe(code);
      expect(recorded?.at?.toISOString()).toBe((body.error.details as { at: string }).at);
      const { repos } = await listRepos(app);
      expect(repos.find((r) => r.id === repo.id)?.access_problem).toMatchObject({
        code,
        source: 'pr_sync',
      });
      await app.close();
    },
  );

  it.each([500, 429])(
    'a PR sync that fails for a passing reason (%i) still serves the stored PRs',
    async (status) => {
      const app = await makeApp(githubFailingWith(status));
      const repo = await insertRepo();
      await insertPull(repo.id);

      const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

      expect(res.statusCode).toBe(200);
      expect(PrMeta.strict().array().parse(res.json()).map((p) => p.title)).toEqual(['Stored title']);
      expect((await syncProblemOf(repo.id))?.code).toBe(status === 500 ? 'network' : 'unknown');
      await app.close();
    },
  );

  it('a sync outcome recorded for another workspace leaves the repo untouched', async () => {
    const app = await makeApp();
    const repo = await insertRepo();
    const otherWorkspaceId = '00000000-0000-4000-8000-000000000000';

    await app.container.reposRepo.setSyncProblem(otherWorkspaceId, repo.id, 'auth_failed');
    expect((await syncProblemOf(repo.id))?.code).toBeNull();

    await app.container.reposRepo.setSyncProblem(workspaceId, repo.id, 'auth_failed');
    await app.container.reposRepo.setSyncProblem(otherWorkspaceId, repo.id, null);
    expect((await syncProblemOf(repo.id))?.code).toBe('auth_failed');
    await app.close();
  });

  it('a sync that works again lists the PRs and clears the problem', async () => {
    const failing = await makeApp(githubFailingWith(404));
    const repo = await insertRepo();
    await insertPull(repo.id);
    await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);
    expect((await failing.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` })).statusCode).toBe(
      424,
    );
    await failing.close();

    const working = await makeApp();
    const res = await working.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

    expect(res.statusCode).toBe(200);
    expect(PrMeta.strict().array().parse(res.json()).map((p) => p.title)).toContain('Stored title');
    expect((await syncProblemOf(repo.id))?.code).toBeNull();
    // Rule 12 still runs: the access-type clone failure is retried once.
    expect(await cloneJobCount(repo.id)).toBe(2);
    const after = await listRepos(working);
    expect(after.repos.find((r) => r.id === repo.id)?.access_problem).toBeNull();
    await working.container.jobs.onIdle();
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

  // Spec 005, rule 12: a GitHub call that works after an access-type clone
  // failure retries the clone once, so a fixed token does not need a manual Retry.
  describe('automatic clone retry once access is back', () => {
    it('a sync that works after a no_access clone enqueues one clone, shown as in flight', async () => {
      const git = new GatedGitClient();
      const app = await makeApp(undefined, git);
      const repo = await insertRepo();
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);

      const pulls = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      expect(pulls.statusCode).toBe(200);

      expect(await cloneJobCount(repo.id)).toBe(2);
      const { repos } = await listRepos(app);
      const dto = repos.find((r) => r.id === repo.id);
      expect(['pending', 'cloning']).toContain(dto?.clone_status);
      expect(dto?.access_problem).toBeNull();

      // A second sync while that clone is in flight enqueues nothing more.
      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      expect(await cloneJobCount(repo.id)).toBe(2);

      git.open();
      await app.container.jobs.onIdle();
      const after = await listRepos(app);
      expect(after.repos.find((r) => r.id === repo.id)).toMatchObject({
        clone_status: 'ready',
        access_problem: null,
      });
      await app.close();
    });

    it('concurrent retries of one repo enqueue only one clone', async () => {
      const git = new GatedGitClient();
      const app = await makeApp(undefined, git);
      const repo = await insertRepo();
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);

      // The use case the PR-list read and the poll call, three times at once.
      const enqueued = await Promise.all(
        [1, 2, 3].map(() => app.container.repos.retryCloneIfAccessRestored(workspaceId, repo.id)),
      );

      expect(enqueued.filter(Boolean)).toHaveLength(1);
      expect(await cloneJobCount(repo.id)).toBe(2);
      git.open();
      await app.container.jobs.onIdle();
      await app.close();
    });

    it('a working poll also retries the clone', async () => {
      const app = await makeApp();
      const repo = await insertRepo();
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_404);

      const res = await app.inject({ method: 'POST', url: `/repos/${repo.id}/poll` });
      expect(res.statusCode).toBe(200);
      await app.container.jobs.onIdle();

      expect(await cloneJobCount(repo.id)).toBe(2);
      const { repos } = await listRepos(app);
      expect(repos.find((r) => r.id === repo.id)?.clone_status).toBe('ready');
      await app.close();
    });

    it('a network clone failure is not retried by a sync', async () => {
      const app = await makeApp();
      const repo = await insertRepo();
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_NETWORK);

      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });

      expect(await cloneJobCount(repo.id)).toBe(1);
      const { repos } = await listRepos(app);
      expect(repos.find((r) => r.id === repo.id)?.access_problem?.code).toBe('network');
      await app.close();
    });

    it('a failed re-fetch of an existing clone is retried once, and that retry not again', async () => {
      const git = new GatedGitClient(GIT_404);
      const app = await makeApp(undefined, git);
      const repo = await insertRepo();
      await pg.handle.db
        .update(t.repos)
        .set({ clonePath: '/mock/clones/acme/already' })
        .where(sql`${t.repos.id} = ${repo.id}`);
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);

      const res = await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      expect(res.statusCode).toBe(200);

      expect(await cloneJobCount(repo.id)).toBe(2);
      expect(await latestCloneTrigger(repo.id)).toBe('access_restored');

      // The retry fails too: its failure is shown and never retried automatically.
      git.open();
      await app.container.jobs.onIdle();
      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      await app.container.jobs.onIdle();
      expect(await cloneJobCount(repo.id)).toBe(2);
      const { repos } = await listRepos(app);
      expect(repos.find((r) => r.id === repo.id)).toMatchObject({
        clone_path: '/mock/clones/acme/already',
        clone_status: 'failed',
        access_problem: { code: 'not_found', source: 'clone' },
      });
      await app.close();
    });

    it('a retried clone that fails again shows its code, and is not retried again', async () => {
      const git = new GatedGitClient(GIT_404);
      const app = await makeApp(undefined, git);
      const repo = await insertRepo();
      await insertCloneJob(repo.id, 'failed', new Date('2020-01-01T00:00:00.000Z'), GIT_403);

      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      git.open();
      await app.container.jobs.onIdle();

      const { repos } = await listRepos(app);
      expect(repos.find((r) => r.id === repo.id)).toMatchObject({
        clone_status: 'failed',
        access_problem: { code: 'not_found', source: 'clone' },
      });

      // The loop guard: the failed job was itself the automatic retry.
      await app.inject({ method: 'GET', url: `/repos/${repo.id}/pulls` });
      await app.container.jobs.onIdle();
      expect(await cloneJobCount(repo.id)).toBe(2);
      await app.close();
    });
  });
});
