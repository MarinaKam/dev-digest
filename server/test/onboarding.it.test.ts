import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { OnboardingGenerateAccepted, OnboardingView, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const narrative = {
  architecture: { body: 'Body.', diagram: null },
  critical_paths: [],
  how_to_run: [],
  guided_reading: [{ path: 'src/a.ts', why: 'start here' }],
  first_tasks: [],
};

/** A model whose answer waits for `release()`, so a test can look at the page meanwhile. */
class GatedLLM extends MockLLMProvider {
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => {};
  fail = false;
  text = 'first';
  hold() {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }
  release() {
    this.open();
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    await this.gate;
    if (this.fail) throw new Error('provider exploded');
    const res = await super.completeStructured(req);
    const data = { ...(res.data as object), architecture: { body: this.text, diagram: null } } as T;
    return { ...res, data };
  }
}

d('onboarding routes', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let llm: GatedLLM;
  let workspaceId: string;
  let n = 0;
  /** Index state by repo id; a repo without an entry has never been indexed. */
  const index = new Map<string, { sha: string; status: string }>();

  const repoIntel = {
    getIndexState: async (repoId: string) => {
      const s = index.get(repoId);
      return {
        repoId,
        status: s?.status ?? 'degraded',
        filesIndexed: 1,
        filesSkipped: 0,
        durationMs: 0,
        lastIndexedSha: s?.sha ?? '',
        indexerVersion: 1,
        updatedAt: new Date(),
        hasState: s !== undefined,
      };
    },
    getRankedFiles: async () => [{ path: 'src/a.ts', pagerank: 0.5, hotness: 0, rank: 0.5, percentile: 1 }],
    getCriticalPaths: async () => [],
    getRepoFacts: async () => ({
      languages: [],
      manifests: [],
      dependencies: [],
      folders: [],
      commands: [],
      routes: [],
    }),
  } as unknown as RepoIntel;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    if (!ws) throw new Error('seed did not create a workspace');
    workspaceId = ws.id;
    llm = new GatedLLM('openai', { structured: narrative });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'test-key' }),
        llm: { openrouter: llm, openai: llm },
        repoIntel,
        tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function newRepo(opts: { clone?: boolean; indexed?: boolean; workspace?: string } = {}) {
    const name = `ob-${++n}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.workspace ?? workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: opts.clone === false ? null : `/tmp/${name}`,
      })
      .returning({ id: t.repos.id });
    if (!repo) throw new Error('repo not inserted');
    if (opts.indexed !== false) index.set(repo.id, { sha: 'sha-1', status: 'full' });
    return repo.id;
  }

  const get = async (repoId: string) => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/onboarding` });
    expect(res.statusCode).toBe(200);
    return res.json() as OnboardingView;
  };
  const post = (repoId: string) => app.inject({ method: 'POST', url: `/repos/${repoId}/onboarding/generate` });
  const rows = (repoId: string) =>
    pg.handle.db.select().from(t.onboarding).where(eq(t.onboarding.repoId, repoId));
  /** Poll the page until it leaves `generating`. */
  async function settle(repoId: string): Promise<OnboardingView> {
    for (let i = 0; i < 200; i++) {
      const view = await get(repoId);
      if (view.state !== 'generating') return view;
      await new Promise((r) => setTimeout(r, 10));
    }
    throw new Error('generation did not finish');
  }

  it('is unavailable without a clone or index state, and POST answers 409 (AC-3)', async () => {
    const noClone = await newRepo({ clone: false });
    const noIndex = await newRepo({ indexed: false });
    for (const id of [noClone, noIndex]) {
      expect((await get(id)).state).toBe('unavailable');
      const res = await post(id);
      expect(res.statusCode).toBe(409);
      expect(res.json().error.code).toBe('onboarding_unavailable');
      expect(await rows(id)).toHaveLength(0);
    }
  });

  it('answers 202 generating, then ready; a second POST while running is 409 (AC-5, AC-6)', async () => {
    const id = await newRepo();
    expect((await get(id)).state).toBe('none');
    llm.hold();
    const res = await post(id);
    expect(res.statusCode).toBe(202);
    expect(res.json() as OnboardingGenerateAccepted).toEqual({ state: 'generating' });
    expect((await get(id)).state).toBe('generating');
    const again = await post(id);
    expect(again.statusCode).toBe(409);
    expect(again.json().error.code).toBe('onboarding_running');
    llm.release();
    const view = await settle(id);
    expect(view.state).toBe('ready');
    expect(view.tour?.outcome).toBe('narrative');
    expect(view.stale).toBe(false);
    expect(await rows(id)).toHaveLength(1);
  });

  it('marks the tour stale when the index sha moved (AC-9)', async () => {
    const id = await newRepo();
    await post(id);
    expect((await settle(id)).stale).toBe(false);
    index.set(id, { sha: 'sha-2', status: 'full' });
    const view = await get(id);
    expect(view.state).toBe('ready');
    expect(view.stale).toBe(true);
  });

  it('keeps one row per repo with the second values (AC-28)', async () => {
    const id = await newRepo();
    llm.text = 'one';
    await post(id);
    await settle(id);
    llm.text = 'two';
    await post(id);
    const view = await settle(id);
    const stored = await rows(id);
    expect(stored).toHaveLength(1);
    expect(view.tour?.sections[0]?.body).toBe('two');
  });

  it('a failing regeneration replaces the narrative with a skeleton (AC-23)', async () => {
    const id = await newRepo();
    llm.text = 'narrative text';
    await post(id);
    expect((await settle(id)).tour?.outcome).toBe('narrative');
    llm.fail = true;
    try {
      await post(id);
      const view = await settle(id);
      expect(view.state).toBe('ready');
      expect(view.tour?.outcome).toBe('skeleton');
      expect(view.tour?.degraded_reason).toBe('llm_failed');
      expect(view.tour?.sections[0]?.body).toBe('');
      expect(await rows(id)).toHaveLength(1);
    } finally {
      llm.fail = false;
    }
  });

  it('answers 404 for a repo of another workspace and for an unknown repo', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning({ id: t.workspaces.id });
    if (!other) throw new Error('workspace not inserted');
    const foreign = await newRepo({ workspace: other.id });
    for (const id of [foreign, '00000000-0000-4000-8000-000000000000']) {
      expect((await app.inject({ method: 'GET', url: `/repos/${id}/onboarding` })).statusCode).toBe(404);
      expect((await post(id)).statusCode).toBe(404);
    }
    expect(await rows(foreign)).toHaveLength(0);
  });
});
