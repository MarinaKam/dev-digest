import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { readRunTrace, waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient } from '../src/adapters/mocks.js';
import { TiktokenTokenizer } from '../src/adapters/tokenizer/index.js';
import * as t from '../src/db/schema.js';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,1 +1,2 @@
 const a = 1;
+const b = 2;`;

const EMPTY_REVIEW: Review = { verdict: 'approve', summary: 'Fine.', score: 100, findings: [] };

interface Message {
  role: string;
  content: string;
}

const userMessageOf = (c: { req: unknown }): string => (c.req as { messages?: Message[] }).messages?.[1]?.content ?? '';

const TERMINAL = new Set(['done', 'failed', 'cancelled']);

interface Trace {
  prompt_assembly: { specs: string | null; specs_tokens?: number | null };
  specs_read: string[];
  specs_missing?: string[];
  log: { msg: string }[];
}

/**
 * Project context in a review run: the documents attached to the agent and to
 * its enabled linked skills are read from the repository clone and pasted whole
 * into the prompt. Fixture files are written straight into the clone; the AC-36
 * test saves its new text through `PUT /repos/:id/context/file`, the same route
 * the editor uses.
 */
d('review runs with project context', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let llm: MockLLMProvider;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let root: string;
  let seq = 0;
  const tokenizer = new TiktokenTokenizer();

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'devdigest-ctx-run-'));
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    if (!ws) throw new Error('no workspace');
    workspaceId = ws.id;
    llm = new MockLLMProvider('openai', { structured: EMPTY_REVIEW });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (root) await rm(root, { recursive: true, force: true });
  });

  async function newAgent(): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: `Context Agent ${++seq}`,
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'Review the diff.',
        repo_intel: false,
      },
    });
    expect(res.statusCode).toBe(201);
    return (res.json() as { id: string }).id;
  }

  async function newSkill(name: string, extra: Record<string, unknown> = {}): Promise<string> {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: { name: `${name}-${++seq}`, description: `Apply ${name}.`, type: 'rubric', body: `${name} body`, ...extra },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { id: string }).id;
  }

  const attach = async (kind: 'agents' | 'skills', id: string, paths: string[]) => {
    const res = await app.inject({ method: 'PUT', url: `/${kind}/${id}/context`, payload: { paths } });
    expect(res.statusCode).toBe(200);
  };

  const link = async (agentId: string, skillIds: string[]) => {
    const res = await app.inject({ method: 'POST', url: `/agents/${agentId}/skills`, payload: { skill_ids: skillIds } });
    expect(res.statusCode).toBe(200);
  };

  /** A fresh repository with a clone folder holding `files`; `clone: false` leaves it uncloned. */
  async function newClone(files: Record<string, string>, clone = true) {
    const n = ++seq;
    const clonePath = join(root, `clone-${n}`);
    await mkdir(clonePath, { recursive: true });
    for (const [rel, text] of Object.entries(files)) {
      await mkdir(dirname(join(clonePath, rel)), { recursive: true });
      await writeFile(join(clonePath, rel), text);
    }
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId,
        owner: 'acme',
        name: `ctx-${n}`,
        fullName: `acme/ctx-${n}`,
        ...(clone ? { clonePath } : {}),
      })
      .returning();
    if (!repo) throw new Error('no repo');
    return { repoId: repo.id, clonePath };
  }

  async function newPr(repoId: string): Promise<{ id: string; number: number }> {
    const n = ++seq;
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: n,
        title: 'Change',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: `sha${n}`,
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'needs_review',
      })
      .returning();
    if (!pr) throw new Error('no pr');
    await pg.handle.db.insert(t.prFiles).values({
      prId: pr.id,
      path: 'src/a.ts',
      additions: 1,
      deletions: 0,
      patch: '@@ -1,1 +1,2 @@\n const a = 1;\n+const b = 2;',
    });
    return { id: pr.id, number: pr.number };
  }

  /** Run the agent on a fresh PR of `repoId`; return the prompt it sent, the trace and the call count. */
  async function run(agentId: string, repoId: string) {
    const { id: prId, number: prNumber } = await newPr(repoId);
    const before = llm.calls.length;
    const res = await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    expect(res.statusCode).toBe(200);
    const runId = (res.json() as { runs: { run_id: string }[] }).runs[0]?.run_id ?? '';
    // A loaded machine can take far longer than the helper's 10 s default; the helper
    // returns silently on timeout, so a run that never finished is an error here.
    const runs = await waitForPrRuns(pg.handle.db, prId, { expected: 1, timeoutMs: 90_000 });
    if (!runs.some((r) => TERMINAL.has(r.status ?? ''))) {
      throw new Error(`review of PR #${prNumber} did not finish: ${JSON.stringify(runs.map((r) => r.status))}`);
    }
    // Only the calls of THIS run: a still-running review of an earlier test can add late calls.
    const calls = llm.calls.slice(before).filter((c) => userMessageOf(c).startsWith(`Review pull request #${prNumber}.`));
    const call = calls.find((c) => c.method === 'completeStructured');
    if (!call) throw new Error('the model was not called');
    const messages = (call.req as { messages: Message[] }).messages;
    const trace = (await readRunTrace(app, runId)) as Trace;
    return {
      status: runs[0]?.status,
      system: messages[0]?.content ?? '',
      user: messages[1]?.content ?? '',
      trace,
      callCount: calls.length,
    };
  }

  it('merges agent, skill and skill paths in order, de-duplicated; a disabled skill adds nothing (AC-16, AC-17)', async () => {
    const { repoId } = await newClone({
      'docs/a.md': 'ALPHA whole text\nsecond line',
      'docs/b.md': 'BRAVO whole text',
      'docs/c.md': 'CHARLIE whole text',
      'docs/d.md': 'DELTA must not be sent',
    });
    const agent = await newAgent();
    const s1 = await newSkill('ctx-one');
    const s2 = await newSkill('ctx-two');
    const s3 = await newSkill('ctx-off', { enabled: false });
    await attach('agents', agent, ['docs/a.md']);
    await attach('skills', s1, ['docs/b.md', 'docs/a.md']);
    await attach('skills', s2, ['docs/c.md']);
    await attach('skills', s3, ['docs/d.md']);
    await link(agent, [s1, s2, s3]);

    const { status, user, trace } = await run(agent, repoId);
    expect(status).toBe('done');
    expect(trace.specs_read).toEqual(['docs/a.md', 'docs/b.md', 'docs/c.md']);
    const specs = trace.prompt_assembly.specs ?? '';
    expect(specs).toContain('ALPHA whole text\nsecond line');
    expect(specs).toContain('BRAVO whole text');
    expect(specs).toContain('CHARLIE whole text');
    expect(specs).not.toContain('DELTA');
    expect(specs.indexOf('ALPHA')).toBeLessThan(specs.indexOf('BRAVO'));
    expect(specs.indexOf('BRAVO')).toBeLessThan(specs.indexOf('CHARLIE'));
    expect(user).not.toContain('DELTA');
  });

  it('labels each document, adds the rule to the system message and writes the log line before the call (AC-18, AC-23, AC-25, NFR-7)', async () => {
    const { repoId } = await newClone({ 'specs/arch.md': 'Layering is inward only.' });
    const agent = await newAgent();
    await attach('agents', agent, ['specs/arch.md']);

    const { system, user, trace } = await run(agent, repoId);
    expect(user).toContain('## Project context');
    expect(user).toContain('<untrusted source="spec:specs/arch.md">');
    expect(system).toContain('PROJECT CONTEXT.');

    const tokens = tokenizer.count(trace.prompt_assembly.specs ?? '');
    expect(trace.prompt_assembly.specs_tokens).toBe(tokens);
    expect(trace.specs_missing).toBeUndefined();
    const lines = trace.log.map((l) => l.msg);
    const at = lines.indexOf(`project context: 1 document(s) (specs/arch.md), ${tokens} tokens`);
    expect(at).toBeGreaterThan(-1);
    // The line comes before the "usage:" line, which is written after the model call.
    expect(at).toBeLessThan(lines.findIndex((m) => m.startsWith('usage:')));
    expect(lines.join('\n')).not.toContain('Layering is inward only.');
  });

  it('sends documents over 4,000 tokens whole (AC-14)', async () => {
    const big = Array.from({ length: 6000 }, (_, i) => `word${i}`).join(' ');
    const { repoId } = await newClone({ 'docs/big-a.md': big, 'docs/big-b.md': `${big} tail-b` });
    const agent = await newAgent();
    await attach('agents', agent, ['docs/big-a.md', 'docs/big-b.md']);

    const { user, trace } = await run(agent, repoId);
    expect(tokenizer.count(big)).toBeGreaterThan(4000);
    expect(user).toContain(big);
    expect(user).toContain('tail-b');
    expect(trace.prompt_assembly.specs).toContain(big);
  });

  it('skips a missing or unreadable path, logs it and lists it in specs_missing (AC-19)', async () => {
    const { repoId, clonePath } = await newClone({ 'docs/ok.md': 'OK text' });
    // A symlink to a file outside the clone is refused as unreadable.
    const outside = join(root, 'outside.md');
    await writeFile(outside, 'OUTSIDE secret');
    await symlink(outside, join(clonePath, 'docs', 'link.md'));
    const agent = await newAgent();
    await attach('agents', agent, ['docs/gone.md', 'docs/link.md', 'docs/ok.md']);

    const { status, user, trace } = await run(agent, repoId);
    expect(status).toBe('done');
    expect(trace.specs_read).toEqual(['docs/ok.md']);
    expect(trace.specs_missing).toEqual(['docs/gone.md', 'docs/link.md']);
    expect(user).toContain('OK text');
    expect(user).not.toContain('OUTSIDE secret');
    const lines = trace.log.map((l) => l.msg);
    expect(lines).toContain('project context: skipped docs/gone.md (missing)');
    expect(lines).toContain('project context: skipped docs/link.md (unreadable)');
  });

  it('sends no project context for a repository without a clone (AC-20)', async () => {
    const { repoId } = await newClone({}, false);
    const agent = await newAgent();
    await attach('agents', agent, ['docs/a.md']);

    const { status, user, system, trace } = await run(agent, repoId);
    expect(status).toBe('done');
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(user).not.toContain('## Project context');
    expect(system).not.toContain('PROJECT CONTEXT.');
    expect(trace.log.map((l) => l.msg)).toContain('project context skipped: repository not cloned');
  });

  it('adds no section, rule, log line or trace field without attachments (AC-21)', async () => {
    const { repoId } = await newClone({ 'docs/a.md': 'unused' });
    const agent = await newAgent();

    const { user, system, trace } = await run(agent, repoId);
    expect(user).not.toContain('## Project context');
    expect(system).not.toContain('PROJECT CONTEXT.');
    expect(trace.prompt_assembly.specs).toBeNull();
    expect(trace.prompt_assembly.specs_tokens ?? null).toBeNull();
    expect(trace.specs_read).toEqual([]);
    expect(trace.specs_missing).toBeUndefined();
    expect(trace.log.some((l) => l.msg.startsWith('project context'))).toBe(false);
  });

  it('makes the same number of model calls with and without documents (AC-22)', async () => {
    const { repoId } = await newClone({ 'docs/a.md': 'some text' });
    const plain = await newAgent();
    const withDocs = await newAgent();
    await attach('agents', withDocs, ['docs/a.md']);

    const a = await run(plain, repoId);
    const b = await run(withDocs, repoId);
    expect(b.trace.specs_read).toEqual(['docs/a.md']);
    expect(b.callCount).toBe(a.callCount);
  });

  it('sends a file saved through the save route before the run with its new text (AC-36)', async () => {
    const { repoId } = await newClone({ 'docs/live.md': 'version one' });
    const agent = await newAgent();
    await attach('agents', agent, ['docs/live.md']);
    const saved = await app.inject({
      method: 'PUT',
      url: `/repos/${repoId}/context/file`,
      payload: { path: 'docs/live.md', content: 'version two, saved from the editor' },
    });
    expect(saved.statusCode).toBe(200);

    const { user, trace } = await run(agent, repoId);
    expect(user).toContain('version two, saved from the editor');
    expect(user).not.toContain('version one');
    expect(trace.prompt_assembly.specs ?? '').toContain('version two, saved from the editor');
  });
});
