import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import type { BriefView, PrDetail, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { BriefService } from '../src/modules/brief/service.js';
import { BRIEF_INPUT_BUDGET, BRIEF_LLM_TIMEOUT_MS } from '../src/modules/brief/constants.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import type { Container } from '../src/platform/container.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const answer = {
  summary: 'Adds a limiter to the public API.',
  risks: [
    {
      kind: 'security',
      title: 'Hardcoded key',
      explanation: 'A key is written into the config.',
      severity: 'high',
      file_refs: ['src/config.ts', 'src/not-in-the-pr.ts'],
    },
  ],
  review_focus: [{ file: 'src/config.ts', line: 3, reason: 'Look at the key.' }],
};

/** Counts requests; can hold until `release()`, fail, or answer with a schema failure. */
class CountingLLM extends MockLLMProvider {
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => {};
  failWith: Error | null = null;
  /** What the model answers; the default `answer` when null. */
  answerData: unknown = null;
  /** `null` = no usage on the error, an object = the paid usage of a schema failure. */
  malformed: { tokensIn: number; tokensOut: number; costUsd?: number } | false = false;
  hold() {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }
  release() {
    this.open();
  }
  reset() {
    this.calls = [];
    this.failWith = null;
    this.answerData = null;
    this.malformed = false;
    this.release();
  }
  get requests(): StructuredRequest<unknown>[] {
    return this.calls.filter((c) => c.method === 'completeStructured').map((c) => c.req as StructuredRequest<unknown>);
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.calls.push({ method: 'completeStructured', req });
    await this.gate;
    if (this.failWith) throw this.failWith;
    if (this.malformed) {
      throw Object.assign(new Error('Structured output failed schema validation'), {
        code: 'structured_output_invalid',
        ...this.malformed,
      });
    }
    const data = this.answerData ?? answer;
    return {
      data: data as T,
      model: req.model,
      tokensIn: 321,
      tokensOut: 45,
      costUsd: 0.004,
      reasoningTokens: 0,
      raw: JSON.stringify(data),
    };
  }
}

/** GitHub that can go offline and serve per-test detail on top of the mock default. */
class SwitchGitHub extends MockGitHubClient {
  offline = false;
  detail: Partial<PrDetail> = {};
  /** When set, every GitHub detail fetch is noted in it. */
  events: string[] | null = null;
  override async getPullRequest(repo: Parameters<MockGitHubClient['getPullRequest']>[0], n: number) {
    this.events?.push('github');
    if (this.offline) throw new Error('offline');
    return { ...(await super.getPullRequest(repo, n)), ...this.detail };
  }
}

function capture() {
  const records: { level: 'info' | 'error'; record: Record<string, unknown>; msg: string }[] = [];
  const logger = {
    info: (record: object, msg: string) => records.push({ level: 'info', record: record as Record<string, unknown>, msg }),
    error: (record: object, msg: string) => records.push({ level: 'error', record: record as Record<string, unknown>, msg }),
  };
  return { logger, records };
}

d('PR brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let workspaceId: string;
  let llm: CountingLLM;
  let github: SwitchGitHub;
  const keys: Record<string, string | undefined> = { OPENAI_API_KEY: 'test-key', OPENROUTER_API_KEY: 'test-key' };
  const cleanup: string[] = [];
  let n = 0;

  const overrides = () => ({
    embedder: new MockEmbedder(),
    git: new MockGitClient(),
    github,
    secrets: { get: async (k: string) => keys[k] },
    llm: { openai: llm, openrouter: llm, anthropic: llm },
    tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
  });

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    if (!ws) throw new Error('seed did not create a workspace');
    workspaceId = ws.id;
    llm = new CountingLLM('openai');
    github = new SwitchGitHub();
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: overrides(),
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    for (const dir of cleanup) await rm(dir, { recursive: true, force: true });
  });

  async function newPull(
    opts: {
      workspace?: string;
      clonePath?: string | null;
      body?: string | null;
      files?: string[];
      headSha?: string;
    } = {},
  ) {
    const name = `br-${++n}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.workspace ?? workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        clonePath: opts.clonePath === undefined ? null : opts.clonePath,
      })
      .returning({ id: t.repos.id });
    if (!repo) throw new Error('repo not inserted');
    const [pull] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: opts.workspace ?? workspaceId,
        repoId: repo.id,
        number: n,
        title: 'Add limiter',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: opts.headSha ?? `head-${n}`,
        body: opts.body === undefined ? 'No references.' : opts.body,
      })
      .returning({ id: t.pullRequests.id });
    if (!pull) throw new Error('pull not inserted');
    const files = opts.files ?? ['src/config.ts'];
    if (files.length > 0) {
      await pg.handle.db
        .insert(t.prFiles)
        .values(files.map((path) => ({ prId: pull.id, path, additions: 2, deletions: 1 })));
    }
    return pull.id;
  }

  const get = async (id: string) => {
    const res = await app.inject({ method: 'GET', url: `/pulls/${id}/brief` });
    expect(res.statusCode).toBe(200);
    return res.json() as BriefView;
  };
  const post = (id: string) => app.inject({ method: 'POST', url: `/pulls/${id}/brief` });
  const rows = (id: string) => pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, id));
  const service = (logger: ReturnType<typeof capture>['logger']) => new BriefService(app.container, logger);
  async function waitFor(check: () => boolean) {
    for (let i = 0; i < 500 && !check(); i++) await new Promise((r) => setTimeout(r, 10));
    if (!check()) throw new Error('condition not reached');
  }
  /**
   * Counts `requirePull` calls that have settled. A generate() joins the running
   * generation in the microtask right after its `requirePull` settles, so once a
   * waitFor() (a macrotask) sees the count, the call has joined or started.
   */
  function countPullChecks() {
    const proto = BriefService.prototype as unknown as {
      requirePull: (...args: unknown[]) => Promise<unknown>;
    };
    const original = proto.requirePull;
    let settled = 0;
    const spy = vi.spyOn(proto, 'requirePull').mockImplementation(async function (this: unknown, ...args) {
      try {
        return await original.apply(this, args);
      } finally {
        settled++;
      }
    });
    return { settled: () => settled, restore: () => spy.mockRestore() };
  }
  /** A clone folder with the given documents (path -> text). */
  async function makeClone(docs: Record<string, string>) {
    const dir = await mkdtemp(join(tmpdir(), 'brief-clone-'));
    cleanup.push(dir);
    for (const [path, text] of Object.entries(docs)) {
      await mkdir(join(dir, path, '..'), { recursive: true });
      await writeFile(join(dir, path), text);
    }
    return dir;
  }
  /** Attach paths to a temporary enabled agent for the test body, then remove it. */
  async function withAgentPaths(paths: string[], body: () => Promise<void>) {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId,
        name: `brief-agent-${++n}`,
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'review',
        contextPaths: paths,
      })
      .returning({ id: t.agents.id });
    if (!agent) throw new Error('agent not inserted');
    try {
      await body();
    } finally {
      await pg.handle.db.delete(t.agents).where(eq(t.agents.id, agent.id));
    }
  }

  const reset = () => {
    llm.reset();
    github.offline = false;
    github.detail = {};
    github.events = null;
    keys.OPENAI_API_KEY = 'test-key';
  };

  /** A service whose container counts with `tokenizer` instead of the suite's `len / 4`. */
  const serviceWith = (tokenizer: { count: (text: string) => number }, logger: ReturnType<typeof capture>['logger']) => {
    const derived = Object.create(app.container) as Container;
    Object.defineProperty(derived, 'tokenizer', { value: tokenizer });
    return new BriefService(derived, logger);
  };
  const realTokens = (req: StructuredRequest<unknown>) => {
    const tk = new TiktokenTokenizer();
    return req.messages.reduce((sum, m) => sum + tk.count(m.content), 0);
  };
  const prose = (chars: number) => 'The service validates every request before it touches the store. '.repeat(Math.ceil(chars / 66));
  async function storeIntent(prId: string, text: string) {
    await pg.handle.db.insert(t.prIntent).values({ prId, intent: text, inScope: [], outOfScope: [] });
  }

  it('GET with no brief is none and makes no model call (AC-1)', async () => {
    reset();
    const id = await newPull({ headSha: 'sha-1' });
    expect(await get(id)).toEqual({
      status: 'none',
      brief: null,
      stale: false,
      current_head_sha: 'sha-1',
      last_error: null,
    });
    expect(llm.requests).toHaveLength(0);
  });

  it('GET and POST of another workspace PR are 404', async () => {
    reset();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${randomUUID()}` }).returning();
    if (!other) throw new Error('workspace not inserted');
    const id = await newPull({ workspace: other.id });
    expect((await app.inject({ method: 'GET', url: `/pulls/${id}/brief` })).statusCode).toBe(404);
    expect((await post(id)).statusCode).toBe(404);
    expect(llm.requests).toHaveLength(0);
  });

  it('a generate from another workspace for an in-flight PR id is 404 and does not join', async () => {
    reset();
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${randomUUID()}` }).returning();
    if (!other) throw new Error('workspace not inserted');
    const id = await newPull();
    const svc = service(capture().logger);
    llm.hold();
    const first = svc.generate(workspaceId, id);
    await waitFor(() => llm.requests.length === 1);
    await expect(svc.generate(other.id, id)).rejects.toMatchObject({ statusCode: 404 });
    llm.release();
    expect((await first).status).toBe('ready');
    expect(llm.requests).toHaveLength(1);
  });

  it('answers generating while a generation is held, then ready (AC-2, AC-4)', async () => {
    reset();
    const id = await newPull();
    llm.hold();
    const pending = post(id);
    await waitFor(() => llm.requests.length === 1);
    const during = await get(id);
    expect(during.status).toBe('generating');
    expect(during.brief).toBeNull();
    llm.release();
    expect((await pending).statusCode).toBe(200);
    const after = await get(id);
    expect(after.status).toBe('ready');
    expect(after.brief?.summary).toBe(answer.summary);
  });

  it('two concurrent POSTs make one model call and identical bodies (AC-3)', async () => {
    reset();
    const id = await newPull();
    llm.hold();
    const checks = countPullChecks();
    let a: Awaited<ReturnType<typeof post>>;
    let b: Awaited<ReturnType<typeof post>>;
    try {
      const first = post(id);
      await waitFor(() => llm.requests.length === 1);
      const second = post(id);
      // Release only once the second POST has passed its workspace check and joined.
      await waitFor(() => checks.settled() === 2);
      llm.release();
      [a, b] = await Promise.all([first, second]);
    } finally {
      checks.restore();
    }
    expect(a.statusCode).toBe(200);
    expect(b.body).toBe(a.body);
    expect(llm.requests).toHaveLength(1);
  });

  it('two concurrent generations write exactly one generated record (AC-3, AC-20)', async () => {
    reset();
    const id = await newPull();
    const { logger, records } = capture();
    const svc = service(logger);
    llm.hold();
    const checks = countPullChecks();
    let a: BriefView;
    let b: BriefView;
    try {
      const first = svc.generate(workspaceId, id);
      await waitFor(() => llm.requests.length === 1);
      const second = svc.generate(workspaceId, id);
      // Release only once the second call has passed its workspace check and joined.
      await waitFor(() => checks.settled() === 2);
      llm.release();
      [a, b] = await Promise.all([first, second]);
    } finally {
      checks.restore();
    }
    expect(b).toEqual(a);
    expect(records.filter((r) => r.msg === 'brief: generated')).toHaveLength(1);
    expect(records).toHaveLength(1);
    expect(llm.requests).toHaveLength(1);
  });

  it('POST then GET carry the same brief; a second success replaces it with a newer time (AC-5, AC-26)', async () => {
    reset();
    const id = await newPull();
    const { logger, records } = capture();
    const svc = service(logger);
    const first = await svc.generate(workspaceId, id);
    expect(await get(id)).toEqual(first);
    await new Promise((r) => setTimeout(r, 20));
    const second = await svc.generate(workspaceId, id);
    expect(second.brief?.generated_at).not.toBe(first.brief?.generated_at);
    expect(new Date(second.brief?.generated_at ?? 0).getTime()).toBeGreaterThan(
      new Date(first.brief?.generated_at ?? 0).getTime(),
    );
    expect(await get(id)).toEqual(second);
    expect(await rows(id)).toHaveLength(1);
    expect(records.filter((r) => r.msg === 'brief: generated')).toHaveLength(2);
  });

  it('GET with a stored brief is ready, makes no model call and writes no record (AC-23)', async () => {
    reset();
    const id = await newPull();
    const { logger, records } = capture();
    await service(logger).generate(workspaceId, id);
    const before = llm.requests.length;
    records.length = 0;
    const view = await get(id);
    expect(view.status).toBe('ready');
    expect(llm.requests).toHaveLength(before);
    expect(records).toHaveLength(0);
  });

  it('stores the head SHA the pull row held at generation; a moved head is stale, no generation (AC-24, AC-25)', async () => {
    reset();
    const id = await newPull({ headSha: 'sha-old' });
    const view = (await (await post(id)).json()) as BriefView;
    expect(view.brief?.head_sha).toBe('sha-old'); // not GitHub's 'a1b2c3d4'
    expect(view.stale).toBe(false);
    const calls = llm.requests.length;
    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-new' }).where(eq(t.pullRequests.id, id));
    const after = await get(id);
    expect(after.stale).toBe(true);
    expect(after.current_head_sha).toBe('sha-new');
    expect(after.brief?.head_sha).toBe('sha-old');
    expect(llm.requests).toHaveLength(calls);
  });

  it('runs on the stored files when GitHub is offline (AC-6)', async () => {
    reset();
    github.offline = true;
    const id = await newPull({ files: ['src/stored-only.ts'] });
    expect((await post(id)).statusCode).toBe(200);
    expect(llm.requests).toHaveLength(1);
    const text = llm.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
    expect(text).toContain('src/stored-only.ts');
  });

  it('keeps refs to a file that files_capped dropped from the prompt (allowed paths come from the untrimmed facts)', async () => {
    reset();
    // src/config.ts is the smallest change, so the over-budget cap drops it first.
    const bulk = Array.from({ length: 300 }, (_, i) => ({
      path: `src/bulk/${'nested-directory-'.repeat(6)}file-${i}.ts`,
      additions: 50,
      deletions: 5,
      patch: '',
    }));
    github.detail = { files: [...bulk, { path: 'src/config.ts', additions: 0, deletions: 0, patch: '' }] };
    const id = await newPull();
    const { logger, records } = capture();
    const view = await service(logger).generate(workspaceId, id);
    const prompt = llm.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
    expect(prompt).not.toContain('src/config.ts');
    expect(records.find((r) => r.msg === 'brief: generated')?.record.trimmed).toContain('files_capped');
    // the answer's `src/not-in-the-pr.ts` ref is still dropped; the capped-out file's refs survive
    const stored = (await get(id)).brief;
    expect(stored?.risks[0]?.file_refs).toEqual(['src/config.ts']);
    expect(stored?.review_focus.map((item) => item.file)).toEqual(['src/config.ts']);
    expect(view.brief).toEqual(stored);
  });

  it('is 422 pr_files_unavailable with no model call when no files remain (AC-7)', async () => {
    reset();
    github.offline = true;
    const id = await newPull({ files: [] });
    const { logger, records } = capture();
    const res = await post(id);
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('pr_files_unavailable');
    expect(llm.requests).toHaveLength(0);
    // online and GitHub returns no files: the stored ones are replaced by none
    reset();
    github.detail = { files: [] };
    const other = await newPull();
    await expect(service(logger).generate(workspaceId, other)).rejects.toMatchObject({
      code: 'pr_files_unavailable',
      statusCode: 422,
    });
    expect(llm.requests).toHaveLength(0);
    expect(records.filter((r) => r.msg === 'brief: failed')).toHaveLength(1);
    expect((await get(other)).last_error?.code).toBe('pr_files_unavailable');
  });

  it('never computes the intent: one call, intent missing, no pr_intent row (AC-10)', async () => {
    reset();
    const id = await newPull();
    const view = (await (await post(id)).json()) as BriefView;
    expect(llm.requests).toHaveLength(1);
    expect(llm.calls).toHaveLength(1);
    expect(view.brief?.missing).toContain('intent');
    expect(await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, id))).toHaveLength(0);
  });

  it('linked_issue is missing only for a #N reference without an issue (AC-12)', async () => {
    reset();
    github.offline = true;
    const offline = await newPull({ body: 'Fixes #12' });
    expect(((await (await post(offline)).json()) as BriefView).brief?.missing).toContain('linked_issue');
    reset();
    github.detail = { body: 'No reference at all.' };
    const online = await newPull({ body: 'Fixes #12' });
    expect(((await (await post(online)).json()) as BriefView).brief?.missing).not.toContain('linked_issue');
  });

  it('reads attached specs: none, all unreadable, or one readable (AC-13)', async () => {
    reset();
    const paths = ['docs/a.md', 'docs/gone.md'];
    await withAgentPaths(paths, async () => {
      const noClone = await newPull({ clonePath: null });
      expect(((await (await post(noClone)).json()) as BriefView).brief?.missing).toContain('specs');

      const clonePath = await makeClone({ 'docs/a.md': 'SPEC-A-TEXT', 'docs/bad.md': '' });
      await writeFile(join(clonePath, 'docs/bad.md'), Buffer.from([0xff, 0xfe, 0xfd]));
      const folderGone = await newPull({ clonePath: join(clonePath, 'nope') });
      expect(((await (await post(folderGone)).json()) as BriefView).brief?.missing).toContain('specs');

      const emptyClone = await makeClone({ 'other.txt': 'x' });
      const allMissing = await newPull({ clonePath: emptyClone });
      expect(((await (await post(allMissing)).json()) as BriefView).brief?.missing).toContain('specs');

      llm.calls = [];
      const readable = await newPull({ clonePath });
      const view = (await (await post(readable)).json()) as BriefView;
      expect(view.brief?.missing).not.toContain('specs');
      const text = llm.requests[0]?.messages.map((m) => m.content).join('\n') ?? '';
      expect(text).toContain('SPEC-A-TEXT');
    });
    await withAgentPaths(['docs/bad.md'], async () => {
      const clonePath = await makeClone({ 'docs/bad.md': 'x' });
      await writeFile(join(clonePath, 'docs/bad.md'), Buffer.from([0xff, 0xfe, 0xfd]));
      const id = await newPull({ clonePath });
      expect(((await (await post(id)).json()) as BriefView).brief?.missing).toContain('specs');
    });
  });

  it('makes exactly one request without a reprompt and logs attempts 1 (AC-16, AC-20)', async () => {
    reset();
    const id = await newPull();
    llm.failWith = new Error('provider exploded');
    const { logger, records } = capture();
    await expect(service(logger).generate(workspaceId, id)).rejects.toMatchObject({
      code: 'llm_failed',
      statusCode: 502,
    });
    expect(llm.requests).toHaveLength(1);
    expect(llm.requests[0]).toMatchObject({ maxRetries: 0, transportRetries: 0, reasoning: { effort: 'none' } });
    expect(llm.requests[0]?.signal).toBeInstanceOf(AbortSignal);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ level: 'error', msg: 'brief: failed', record: { attempts: 1, tokens_in: null, cost_usd: null } });
  });

  it('uses the registry default model, and the request carries reasoning none (AC-17, AC-20)', async () => {
    reset();
    const id = await newPull();
    const { logger, records } = capture();
    await service(logger).generate(workspaceId, id);
    expect(records[0]).toMatchObject({
      level: 'info',
      msg: 'brief: generated',
      record: { provider: 'openai', model: 'gpt-4.1', attempts: 1, tokens_in: 321, tokens_out: 45, cost_usd: 0.004, reasoning_tokens: 0 },
    });
    expect(llm.requests[0]?.reasoning).toEqual({ effort: 'none' });
  });

  it('a malformed answer is 502 brief_invalid_output and logs the paid usage (AC-18, AC-20)', async () => {
    reset();
    const id = await newPull();
    llm.malformed = { tokensIn: 200, tokensOut: 30, costUsd: 0.002 };
    const res = await post(id);
    expect(res.statusCode).toBe(502);
    expect(res.json().error.code).toBe('brief_invalid_output');
    expect(await rows(id)).toHaveLength(0);

    const { logger, records } = capture();
    await expect(service(logger).generate(workspaceId, id)).rejects.toMatchObject({ code: 'brief_invalid_output' });
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'error',
      msg: 'brief: failed',
      record: { tokens_in: 200, tokens_out: 30, cost_usd: 0.002 },
    });

    llm.malformed = { tokensIn: 200, tokensOut: 30 };
    const noCost = capture();
    await expect(service(noCost.logger).generate(workspaceId, id)).rejects.toMatchObject({ code: 'brief_invalid_output' });
    expect(noCost.records[0]?.record).toMatchObject({ tokens_in: 200, tokens_out: 30, cost_usd: null });
  });

  it('a failure keeps the old brief and shows last_error; secrets in the error text are redacted (AC-19)', async () => {
    reset();
    const id = await newPull();
    const ok = (await (await post(id)).json()) as BriefView;
    llm.failWith = new Error('401 for key sk-abcdefghijklmnopqrstuvwxyz0123456789\nsecond line');
    const res = await post(id);
    expect(res.statusCode).toBe(502);
    expect(res.body).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    const view = await get(id);
    expect(view.status).toBe('ready');
    expect(view.brief).toEqual(ok.brief);
    expect(view.last_error?.code).toBe('llm_failed');
    expect(view.last_error?.message).not.toContain('sk-abcdefghijklmnopqrstuvwxyz');
    expect(view.last_error?.message).not.toContain('\n');
    // a later success clears the error
    llm.failWith = null;
    expect((await post(id)).statusCode).toBe(200);
    expect((await get(id)).last_error).toBeNull();
  });

  it('is 503 llm_unavailable with zero calls when the key is missing (AC-19)', async () => {
    reset();
    keys.OPENAI_API_KEY = undefined;
    const id = await newPull();
    const res = await post(id);
    expect(res.statusCode).toBe(503);
    expect(res.json().error.code).toBe('llm_unavailable');
    expect(llm.requests).toHaveLength(0);
    expect((await get(id)).last_error?.code).toBe('llm_unavailable');
  });

  it('is 503 llm_unavailable when the provider cannot be built (ConfigError)', async () => {
    reset();
    const { ConfigError } = await import('../src/platform/errors.js');
    const broken = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        ...overrides(),
        llm: {
          openai: new Proxy(llm, {
            get() {
              throw new ConfigError('no key');
            },
          }),
        },
      },
    });
    try {
      const id = await newPull();
      const { logger } = capture();
      await expect(new BriefService(broken.container, logger).generate(workspaceId, id)).rejects.toMatchObject({
        code: 'llm_unavailable',
        statusCode: 503,
      });
      expect(llm.requests).toHaveLength(0);
    } finally {
      await broken.close();
    }
  });

  it('a PR deleted during the generation ends as brief: failed (EC-19)', async () => {
    reset();
    const id = await newPull();
    const { logger, records } = capture();
    llm.hold();
    const pending = service(logger).generate(workspaceId, id);
    const settled = pending.then(
      () => 'ok',
      (e: unknown) => e,
    );
    await waitFor(() => llm.requests.length === 1);
    await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, id));
    llm.release();
    const failure = (await settled) as { statusCode: number; message: string };
    expect(failure.statusCode).toBe(502);
    expect(failure.message).toMatch(/^The brief could not be saved/);
    expect(failure.message).not.toContain('The model call failed');
    const failed = records.filter((r) => r.msg === 'brief: failed');
    expect(failed).toHaveLength(1);
    // The call was paid for: its usage stays in the record.
    expect(failed[0]?.record).toMatchObject({ attempts: 1, tokens_in: 321, tokens_out: 45, cost_usd: 0.004 });
    expect(records.filter((r) => r.msg === 'brief: generated')).toHaveLength(0);
  });

  it('11th POST in a minute is 429 (AC-27)', async () => {
    reset();
    // The global rate-limit plugin is off under NODE_ENV=test: a second app with it on.
    const limited = await buildApp({
      config: { ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv), nodeEnv: 'development', logLevel: 'silent' },
      db: pg.handle.db,
      overrides: overrides(),
    });
    try {
      const url = `/pulls/${randomUUID()}/brief`;
      const codes: number[] = [];
      for (let i = 0; i < 11; i++) codes.push((await limited.inject({ method: 'POST', url })).statusCode);
      expect(codes.slice(0, 10)).toEqual(Array(10).fill(404));
      expect(codes[10]).toBe(429);
    } finally {
      await limited.close();
    }
  });

  it('I1: a stored Intent far over the budget still goes out within 8000 tokens (route, AC-14, NFR-1)', async () => {
    reset();
    const id = await newPull();
    const huge = prose(4 * BRIEF_INPUT_BUDGET * 4);
    await storeIntent(id, huge);
    const res = await post(id);
    expect(res.statusCode).toBe(200);
    expect(llm.requests).toHaveLength(1);
    const req = llm.requests[0] as StructuredRequest<unknown>;
    expect(realTokens(req)).toBeLessThanOrEqual(BRIEF_INPUT_BUDGET);
    expect(req.messages.map((m) => m.content).join('\n').length).toBeLessThan(huge.length);
    // the stored brief keeps the full Intent; only the model input was cut
    expect((await get(id)).brief?.intent?.intent).toBe(huge);
  });

  it('I1: the generated record carries the final count (real tokenizer) and over_budget_cut (AC-14, AC-20)', async () => {
    reset();
    const id = await newPull();
    await storeIntent(id, prose(4 * BRIEF_INPUT_BUDGET * 4));
    const real = new TiktokenTokenizer();
    const { logger, records } = capture();
    const view = await serviceWith(real, logger).generate(workspaceId, id);
    expect(view.status).toBe('ready');
    expect(llm.requests).toHaveLength(1);
    const counted = realTokens(llm.requests[0] as StructuredRequest<unknown>);
    expect(counted).toBeLessThanOrEqual(BRIEF_INPUT_BUDGET);
    expect(records).toHaveLength(1);
    const record = records[0]?.record as { input_tokens: number; trimmed: string[] };
    expect(records[0]?.msg).toBe('brief: generated');
    expect(record.input_tokens).toBe(counted);
    expect(record.trimmed).toContain('over_budget_cut');
    expect(view.brief?.model).toBeTruthy();
  });

  it('I1: input still over the budget after every trim (system text too large) makes no model call and fails pre-call (llm_failed, null usage)', async () => {
    reset();
    const id = await newPull();
    const tooBig = { count: (text: string) => (text.startsWith('You write a short review brief') ? 9000 : Math.ceil(text.length / 4)) };
    const { logger, records } = capture();
    await expect(serviceWith(tooBig, logger).generate(workspaceId, id)).rejects.toMatchObject({
      code: 'llm_failed',
      statusCode: 502,
    });
    expect(llm.requests).toHaveLength(0);
    expect(await rows(id)).toHaveLength(0);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({
      level: 'error',
      msg: 'brief: failed',
      record: { attempts: 0, tokens_in: null, tokens_out: null, cost_usd: null },
    });
    expect((records[0]?.record.input_tokens as number) > BRIEF_INPUT_BUDGET).toBe(true);
    expect((await get(id)).last_error?.code).toBe('llm_failed');
  });

  it('I2: a head that moves while the model call is held makes the POST answer, a joined POST and the GET stale', async () => {
    reset();
    const id = await newPull({ headSha: 'sha-start' });
    llm.hold();
    const checks = countPullChecks();
    let a: Awaited<ReturnType<typeof post>>;
    let b: Awaited<ReturnType<typeof post>>;
    try {
      const first = post(id);
      await waitFor(() => llm.requests.length === 1);
      const second = post(id);
      await waitFor(() => checks.settled() === 2);
      await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-moved' }).where(eq(t.pullRequests.id, id));
      llm.release();
      [a, b] = await Promise.all([first, second]);
    } finally {
      checks.restore();
    }
    expect(llm.requests).toHaveLength(1);
    for (const res of [a, b]) {
      expect(res.statusCode).toBe(200);
      const view = res.json() as BriefView;
      expect(view.stale).toBe(true);
      expect(view.current_head_sha).toBe('sha-moved');
      expect(view.brief?.head_sha).toBe('sha-start'); // D-plan-2: the head read at the start
    }
    const after = await get(id);
    expect(after.stale).toBe(true);
    expect(after.current_head_sha).toBe('sha-moved');
  });

  it('I2: a head that does not move stays fresh in the POST answer and the GET', async () => {
    reset();
    const id = await newPull({ headSha: 'sha-same' });
    llm.hold();
    const pending = post(id);
    await waitFor(() => llm.requests.length === 1);
    llm.release();
    const view = (await (await pending).json()) as BriefView;
    expect(view.stale).toBe(false);
    expect(view.current_head_sha).toBe('sha-same');
    expect((await get(id)).stale).toBe(false);
  });

  it('I3: a model path spelled ./src/..., with spaces or backslashes is stored as the PR file path (end to end)', async () => {
    reset();
    llm.answerData = {
      summary: 'Adds a limiter.',
      risks: [
        { kind: 'k', title: 'a', explanation: 'e', severity: 'high', file_refs: ['./src/config.ts:4-6', ' src\\config.ts '] },
        { kind: 'k', title: 'b', explanation: 'e', severity: 'low', file_refs: ['SRC/config.ts'] },
      ],
      review_focus: [{ file: './src/config.ts', line: 3, reason: 'Look.' }],
    };
    // No patch → no changed ranges → lines stay as the model gave them (the mock default has a patch at 10-13).
    github.detail = { files: [{ path: 'src/config.ts', additions: 2, deletions: 1 }] };
    const id = await newPull();
    const { logger, records } = capture();
    const view = await service(logger).generate(workspaceId, id);
    const stored = (await get(id)).brief;
    expect(stored?.risks.map((r) => r.file_refs)).toEqual([['src/config.ts:4-6', 'src/config.ts']]);
    expect(stored?.review_focus.map((f) => f.file)).toEqual(['src/config.ts']);
    expect(view.brief).toEqual(stored);
    expect(records[0]?.record.dropped_refs).toBe(1 + 0);
  });

  it('AC-44: a focus line outside the changed range is stored at the range start; the prompt lists lines, no hunk body; snapped_lines is logged', async () => {
    reset();
    llm.answerData = {
      summary: 'Adds a limiter.',
      risks: [{ kind: 'k', title: 'a', explanation: 'e', severity: 'high', file_refs: ['src/config.ts:2-3', 'src/config.ts:45'] }],
      review_focus: [
        { file: 'src/config.ts', line: 1, reason: 'Look.' },
        { file: 'src/config.ts', line: 41, reason: 'Inside.' },
      ],
    };
    // The refresh at generation reads the files from GitHub, so the patch is set there.
    github.detail = {
      files: [{ path: 'src/config.ts', additions: 2, deletions: 1, patch: '@@ -38,5 +40,19 @@\n+const hidden = 1;\n context' }],
    };
    const id = await newPull();
    const { logger, records } = capture();
    await service(logger).generate(workspaceId, id);
    const stored = (await get(id)).brief;
    expect(stored?.review_focus.map((f) => f.line)).toEqual([40, 41]);
    expect(stored?.risks[0]?.file_refs).toEqual(['src/config.ts:40', 'src/config.ts:45']);
    const sent = (llm.requests[0]?.messages ?? []).map((m) => m.content).join('\n');
    expect(sent).toContain('lines 40-58');
    expect(sent).not.toContain('const hidden');
    expect(sent).not.toContain('@@');
    expect(records[0]?.record.snapped_lines).toBe(2);
  });

  it('NFR-4: the 60 s signal is created after the GitHub refresh and the token counting, right before the model call', async () => {
    reset();
    const events: string[] = [];
    github.events = events;
    const realTimeout = AbortSignal.timeout.bind(AbortSignal);
    const spy = vi.spyOn(AbortSignal, 'timeout');
    try {
      const id = await newPull();
      const counting = {
        count: (text: string) => {
          events.push('count');
          return Math.ceil(text.length / 4);
        },
      };
      spy.mockImplementation((ms) => {
        events.push('signal');
        return realTimeout(ms);
      });
      const { logger } = capture();
      await serviceWith(counting, logger).generate(workspaceId, id);
      expect(spy.mock.calls.filter(([ms]) => ms === BRIEF_LLM_TIMEOUT_MS)).toHaveLength(1);
      const at = events.indexOf('signal');
      expect(at).toBeGreaterThan(events.lastIndexOf('github'));
      expect(at).toBeGreaterThan(events.lastIndexOf('count'));
      expect(events.indexOf('github')).toBeGreaterThanOrEqual(0);
      expect(events.indexOf('count')).toBeGreaterThanOrEqual(0);
      const req = llm.requests[0] as StructuredRequest<unknown>;
      expect(req.signal?.aborted).toBe(false);
      expect(req.timeoutMs).toBe(BRIEF_LLM_TIMEOUT_MS);
    } finally {
      spy.mockRestore();
    }
  });

  it('uses the workspace override for the model (AC-17)', async () => {
    reset();
    const put = await app.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { risk_brief: { provider: 'openrouter', model: 'z-ai/glm-4.7-flash' } } },
    });
    expect(put.statusCode).toBe(200);
    const id = await newPull();
    const { logger, records } = capture();
    const view = await service(logger).generate(workspaceId, id);
    expect(records[0]?.record).toMatchObject({ provider: 'openrouter', model: 'z-ai/glm-4.7-flash' });
    expect(view.brief?.model).toBe('openrouter/z-ai/glm-4.7-flash');
    expect(llm.requests[0]?.model).toBe('z-ai/glm-4.7-flash');
  });
});
