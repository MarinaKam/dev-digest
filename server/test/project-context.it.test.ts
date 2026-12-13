import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import type { ContextDoc, ContextDocContent, ProjectContextList } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { REFRESH_JOB_KIND } from '../src/modules/_shared/job-kinds.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const SECRET = 'TOP-SECRET=1\n';

/** Every regular file under `root` (except `.git`) by relative path with its bytes, for a byte-identical check. */
async function snapshot(root: string, rel = ''): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const entry of await readdir(join(root, rel), { withFileTypes: true })) {
    const path = rel === '' ? entry.name : `${rel}/${entry.name}`;
    if (entry.name === '.git') continue;
    if (entry.isDirectory()) Object.assign(out, await snapshot(root, path));
    else if (entry.isFile()) out[path] = (await readFile(join(root, path))).toString('base64');
  }
  return out;
}

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], {
    cwd,
    encoding: 'utf8',
  });

/** Project Context routes against a real Postgres and temp clones, with a mock model. */
d('project context', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let llm: MockLLMProvider;
  let workspaceId: string;
  /** Folders this file created; the only ones it removes. */
  const tmpDirs: string[] = [];
  let outside: string;
  let n = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    if (!ws) throw new Error('seed did not create a workspace');
    workspaceId = ws.id;
    outside = await mkdtemp(join(tmpdir(), 'pc-outside-'));
    tmpDirs.push(outside);
    await writeFile(join(outside, '.env'), SECRET);
    await writeFile(join(outside, 'secret.md'), SECRET);
    llm = new MockLLMProvider('openai');
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient(),
        secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'test-key' }),
        llm: { openrouter: llm, openai: llm },
      },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    for (const dir of tmpDirs) await rm(dir, { recursive: true, force: true });
  });

  /** A repo whose clone is a fresh temp folder holding `files`. */
  async function newRepo(files: Record<string, string>, opts: { clone?: boolean; job?: 'running' | 'done' } = {}) {
    const clone = await mkdtemp(join(tmpdir(), 'pc-clone-'));
    tmpDirs.push(clone);
    for (const [path, text] of Object.entries(files)) {
      await mkdir(join(clone, path, '..'), { recursive: true });
      await writeFile(join(clone, path), text);
    }
    const name = `pc-${++n}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}`, clonePath: opts.clone === false ? null : clone })
      .returning({ id: t.repos.id });
    if (!repo) throw new Error('repo not inserted');
    if (opts.job) {
      const at = new Date('2020-01-01T00:00:00Z');
      await pg.handle.db.insert(t.jobs).values({
        workspaceId,
        kind: 'clone',
        payload: { repoId: repo.id, owner: 'acme', name, url: `https://github.com/acme/${name}.git` },
        status: opts.job,
        scheduledAt: at,
        finishedAt: opts.job === 'done' ? at : null,
      });
    }
    return { id: repo.id, clone };
  }

  const list = async (repoId: string) => {
    const res = await app.inject({ method: 'GET', url: `/repos/${repoId}/context` });
    expect(res.statusCode).toBe(200);
    return res.json() as ProjectContextList;
  };
  const getFile = (repoId: string, path: string) =>
    app.inject({ method: 'GET', url: `/repos/${repoId}/context/file?path=${encodeURIComponent(path)}` });
  const put = (repoId: string, payload: unknown) =>
    app.inject({ method: 'PUT', url: `/repos/${repoId}/context/file`, payload: payload as object });
  const jobCount = async () => (await pg.handle.db.select().from(t.jobs)).length;

  describe('listing', () => {
    it('lists matching documents in path order with kind, size and tokens equal to the tokenizer (AC-1, AC-3, AC-4)', async () => {
      const files = {
        'specs/b.md': '# Spec B\nBody of the spec.\n',
        'docs/a.md': '# Doc A\n',
        'insights/c.md': 'An insight with ünïcode.\n',
        'src/docs/z.md': 'nested docs folder\n',
        'src/notes.md': 'no matching folder',
        'README.md': 'root readme',
        'docs/a.txt': 'not markdown',
      };
      const repo = await newRepo(files);
      const body = await list(repo.id);
      expect(body.state).toBe('ok');
      expect(body.limited).toBe(false);
      expect(body.globs).toEqual(['**/{specs,docs,insights}/**/*.md']);
      expect(body.docs.map((x) => x.path)).toEqual(['docs/a.md', 'insights/c.md', 'specs/b.md', 'src/docs/z.md']);
      expect(body.docs.map((x) => x.kind)).toEqual(['docs', 'insights', 'specs', 'docs']);
      for (const doc of body.docs) {
        const text = files[doc.path as keyof typeof files];
        expect(doc.size_bytes).toBe(Buffer.byteLength(text, 'utf8'));
        expect(doc.tokens).toBe(app.container.tokenizer.count(text));
        expect(doc.used_by_agents).toBe(0);
      }
      expect(body.total_tokens).toBe(body.docs.reduce((s, x) => s + x.tokens, 0));
    });

    it('leaves out a symlink, an excluded folder and an unsafe name (AC-2)', async () => {
      const repo = await newRepo({
        'docs/ok.md': 'ok',
        'node_modules/x/docs/a.md': 'dependency doc',
        'docs/a"b.md': 'quote in the name',
        'docs/a<b>.md': 'angle brackets in the name',
      });
      await symlink(join(outside, '.env'), join(repo.clone, 'docs/link.md'));
      await symlink(outside, join(repo.clone, 'docs/linkdir'));
      expect((await list(repo.id)).docs.map((x) => x.path)).toEqual(['docs/ok.md']);
    });

    it('a repo with no matching document lists nothing (EC-1)', async () => {
      const repo = await newRepo({ 'src/index.ts': 'x' });
      expect(await list(repo.id)).toMatchObject({ state: 'ok', docs: [], limited: false, total_tokens: 0 });
    });

    it('2,001 matching files list 2,000 and set limited; 2,000 documents answer in under 2 s (AC-5, NFR-1)', async () => {
      const files: Record<string, string> = {};
      for (let i = 0; i < 2001; i++) files[`docs/f${String(i).padStart(4, '0')}.md`] = `# Doc ${i}\nSome text for document ${i}.\n`;
      const repo = await newRepo(files);
      const cold = Date.now();
      const first = await list(repo.id);
      const coldMs = Date.now() - cold;
      expect(first.limited).toBe(true);
      expect(first.docs).toHaveLength(2000);
      expect(first.docs[0]?.path).toBe('docs/f0000.md');
      expect(first.docs.at(-1)?.path).toBe('docs/f1999.md');

      const warm = Date.now();
      const second = await list(repo.id);
      const warmMs = Date.now() - warm;
      expect(second).toEqual(first);
      expect(warmMs).toBeLessThan(2000);
      // the cold read (every file read and tokenized once) also fits the budget on this fixture
      expect(coldMs).toBeLessThan(2000);
    });

    it('latest clone job running, or no clone path, answers clone_missing; done answers ok (AC-8, EC-2)', async () => {
      const running = await newRepo({ 'docs/a.md': 'x' }, { job: 'running' });
      expect(await list(running.id)).toEqual({
        state: 'clone_missing',
        globs: ['**/{specs,docs,insights}/**/*.md'],
        docs: [],
        limited: false,
        total_tokens: 0,
      });
      const none = await newRepo({ 'docs/a.md': 'x' }, { clone: false });
      expect((await list(none.id)).state).toBe('clone_missing');
      const done = await newRepo({ 'docs/a.md': 'x' }, { job: 'done' });
      expect((await list(done.id)).docs).toHaveLength(1);
    });

    it('listing adds no job row and calls no model (AC-9)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' }, { job: 'done' });
      const jobsBefore = await jobCount();
      const callsBefore = llm.calls.length;
      await list(repo.id);
      await list(repo.id);
      expect(await jobCount()).toBe(jobsBefore);
      expect(llm.calls.length).toBe(callsBefore);
    });

    it('used_by_agents counts agents that hold the path, not skills (AC-7)', async () => {
      const repo = await newRepo({ 'docs/shared.md': 'x', 'docs/solo.md': 'y' });
      const agents = await pg.handle.db.select().from(t.agents).where(eq(t.agents.workspaceId, workspaceId));
      const [a1, a2] = agents;
      if (!a1 || !a2) throw new Error('seed has fewer than two agents');
      await pg.handle.db.update(t.agents).set({ contextPaths: ['docs/shared.md'] }).where(eq(t.agents.id, a1.id));
      await pg.handle.db
        .update(t.agents)
        .set({ contextPaths: ['docs/shared.md', 'docs/solo.md'] })
        .where(eq(t.agents.id, a2.id));
      await pg.handle.db.insert(t.skills).values({
        workspaceId,
        name: 'pc-skill-holder',
        description: 'd',
        type: 'custom',
        source: 'manual',
        body: 'b',
        enabled: true,
        contextPaths: ['docs/shared.md', 'docs/solo.md'],
      });
      const byPath = Object.fromEntries((await list(repo.id)).docs.map((x) => [x.path, x.used_by_agents]));
      expect(byPath).toEqual({ 'docs/shared.md': 2, 'docs/solo.md': 1 });
      // used_by_agents also rides on the file read
      const file = (await getFile(repo.id, 'docs/shared.md')).json() as ContextDocContent;
      expect(file.used_by_agents).toBe(2);
      await pg.handle.db.update(t.agents).set({ contextPaths: [] }).where(eq(t.agents.workspaceId, workspaceId));
    });

    it('a repo of another workspace answers 404 on every route', async () => {
      const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning({ id: t.workspaces.id });
      if (!other) throw new Error('workspace not inserted');
      const [row] = await pg.handle.db
        .insert(t.repos)
        .values({ workspaceId: other.id, owner: 'x', name: 'y', fullName: 'x/y' })
        .returning({ id: t.repos.id });
      if (!row) throw new Error('repo not inserted');
      expect((await app.inject({ method: 'GET', url: `/repos/${row.id}/context` })).statusCode).toBe(404);
      expect((await getFile(row.id, 'docs/a.md')).statusCode).toBe(404);
      expect((await put(row.id, { path: 'docs/a.md', content: 'x' })).statusCode).toBe(404);
    });
  });

  describe('reading a document', () => {
    it('returns the text with the listing fields; 404 for an unlisted path; 400 for an unsafe one', async () => {
      const repo = await newRepo({ 'docs/a.md': '# Hello\n', 'src/notes.md': 'x' });
      const res = await getFile(repo.id, 'docs/a.md');
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({
        path: 'docs/a.md',
        kind: 'docs',
        size_bytes: 8,
        tokens: app.container.tokenizer.count('# Hello\n'),
        used_by_agents: 0,
        content: '# Hello\n',
      });
      expect((await getFile(repo.id, 'docs/missing.md')).statusCode).toBe(404);
      expect((await getFile(repo.id, 'src/notes.md')).statusCode).toBe(400); // no glob match
      expect((await getFile(repo.id, '../../etc/passwd.md')).statusCode).toBe(400);
      expect((await getFile(repo.id, '/etc/passwd.md')).statusCode).toBe(400);
    });

    it('never reads through a symlink', async () => {
      const repo = await newRepo({ 'docs/ok.md': 'ok' });
      await symlink(join(outside, 'secret.md'), join(repo.clone, 'docs/link.md'));
      const res = await getFile(repo.id, 'docs/link.md');
      expect(res.statusCode).toBe(404);
      expect(res.body).not.toContain('TOP-SECRET');
    });
  });

  describe('saving a document', () => {
    it('writes the file, returns the new size and tokens, and a later read returns the text (AC-32)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'old' });
      const content = '# New text\nWith ünïcode.\n';
      const res = await put(repo.id, { path: 'docs/a.md', content });
      expect(res.statusCode).toBe(200);
      const saved = res.json() as ContextDoc;
      expect(saved).toEqual({
        path: 'docs/a.md',
        kind: 'docs',
        size_bytes: Buffer.byteLength(content, 'utf8'),
        tokens: app.container.tokenizer.count(content),
        used_by_agents: 0,
      });
      expect(await readFile(join(repo.clone, 'docs/a.md'), 'utf8')).toBe(content);
      const read = (await getFile(repo.id, 'docs/a.md')).json() as ContextDocContent;
      expect(read.content).toBe(content);
      expect(read.size_bytes).toBe(saved.size_bytes);
      // the list sees the new size and tokens (the token cache is keyed by size and mtime)
      expect((await list(repo.id)).docs[0]).toMatchObject({ size_bytes: saved.size_bytes, tokens: saved.tokens });
    });

    it('accepts exactly the write cap; 204,801 bytes answer 413; a NUL answers 400; the file stays (AC-34)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'keep' });
      const before = await snapshot(repo.clone);
      expect((await put(repo.id, { path: 'docs/a.md', content: 'a'.repeat(204_801) })).statusCode).toBe(413);
      expect((await put(repo.id, { path: 'docs/a.md', content: 'a\0b' })).statusCode).toBe(400);
      expect(await snapshot(repo.clone)).toEqual(before);
      expect((await put(repo.id, { path: 'docs/a.md', content: 'a'.repeat(204_800) })).statusCode).toBe(200);
    });

    it('refuses every bad path and leaves every file byte-identical, the symlink target included (AC-33, EC-20)', async () => {
      const repo = await newRepo({
        'docs/ok.md': 'ok',
        'docs/a.txt': 'text',
        'src/notes.md': 'not under a glob folder',
        'docs/a"b.md': 'quote',
        'docs/dir.md/inner.md': 'a directory named like a document',
      });
      await symlink(join(outside, 'secret.md'), join(repo.clone, 'docs/link.md'));
      await symlink(outside, join(repo.clone, 'docs/linkdir'));
      const before = await snapshot(repo.clone);
      const outsideBefore = await snapshot(outside);

      const cases: [string, string, number][] = [
        ['absolute', '/etc/hosts.md', 400],
        ['absolute inside the clone', join(repo.clone, 'docs/ok.md'), 400],
        ['dot-dot', 'docs/../docs/ok.md', 400],
        ['escaping', '../x/docs/a.md', 400],
        ['not .md', 'docs/a.txt', 400],
        ['no glob match', 'src/notes.md', 400],
        ['quote in the name', 'docs/a"b.md', 400],
        ['backslash', 'docs\\ok.md', 400],
        ['control character', 'docs/o\nk.md', 400],
        ['NUL in the path', 'docs/ok.md\0', 400],
        ['empty', '', 400],
        ['not listed', 'docs/missing.md', 404],
        ['symlink to a file', 'docs/link.md', 404],
        ['file under a symlinked folder', 'docs/linkdir/secret.md', 404],
        ['a directory', 'docs/dir.md', 404],
      ];
      for (const [label, path, status] of cases) {
        const res = await put(repo.id, { path, content: 'OVERWRITTEN' });
        expect(res.statusCode, label).toBe(status);
      }
      expect(await snapshot(repo.clone)).toEqual(before);
      expect(await snapshot(outside)).toEqual(outsideBefore);
      expect(await readFile(join(outside, 'secret.md'), 'utf8')).toBe(SECRET);
    });

    it('a file deleted after the list answers 404 and is not recreated (EC-20)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' });
      await list(repo.id);
      await rm(join(repo.clone, 'docs/a.md'));
      expect((await put(repo.id, { path: 'docs/a.md', content: 'back' })).statusCode).toBe(404);
      expect(await snapshot(repo.clone)).toEqual({});
    });

    it('the last of two saves wins (EC-18)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' });
      await Promise.all([
        put(repo.id, { path: 'docs/a.md', content: 'first' }),
        put(repo.id, { path: 'docs/a.md', content: 'second' }),
      ]);
      expect(['first', 'second']).toContain(await readFile(join(repo.clone, 'docs/a.md'), 'utf8'));
      expect((await put(repo.id, { path: 'docs/a.md', content: 'third' })).statusCode).toBe(200);
      expect(await readFile(join(repo.clone, 'docs/a.md'), 'utf8')).toBe('third');
    });

    it('a malformed body is a 422 and writes nothing', async () => {
      const repo = await newRepo({ 'docs/a.md': 'keep' });
      expect((await put(repo.id, { path: 'docs/a.md' })).statusCode).toBe(422);
      expect(await readFile(join(repo.clone, 'docs/a.md'), 'utf8')).toBe('keep');
    });

    it('creates no commit, moves no ref, shows the file as modified, calls no model and no job (AC-35)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'v1\n', 'src/index.ts': 'x\n' });
      git(repo.clone, 'init', '-q');
      git(repo.clone, 'add', '-A');
      git(repo.clone, 'commit', '-q', '-m', 'init');
      const head = git(repo.clone, 'rev-parse', 'HEAD');
      const log = git(repo.clone, 'log', '--oneline');
      const refs = git(repo.clone, 'for-each-ref');
      const jobsBefore = await jobCount();
      const callsBefore = llm.calls.length;

      expect((await put(repo.id, { path: 'docs/a.md', content: 'v2\n' })).statusCode).toBe(200);

      expect(git(repo.clone, 'rev-parse', 'HEAD')).toBe(head);
      expect(git(repo.clone, 'log', '--oneline')).toBe(log);
      expect(git(repo.clone, 'for-each-ref')).toBe(refs);
      expect(git(repo.clone, 'status', '--porcelain')).toBe(' M docs/a.md\n');
      expect(git(repo.clone, 'diff', '--cached', '--name-only')).toBe('');
      expect(await jobCount()).toBe(jobsBefore);
      expect(llm.calls.length).toBe(callsBefore);
    });

    it('logs one record with the repo id, path and size, and never the text (NFR-7)', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' });
      const records: { record: Record<string, unknown>; message: string }[] = [];
      const service = new ProjectContextService(app.container, {
        info: (record, message) => records.push({ record: record as Record<string, unknown>, message }),
      });
      const content = 'SENSITIVE-DOCUMENT-TEXT';
      await service.save(workspaceId, repo.id, 'docs/a.md', content);
      expect(records).toHaveLength(1);
      expect(records[0]?.record).toEqual({ repo_id: repo.id, path: 'docs/a.md', size_bytes: content.length });
      expect(JSON.stringify(records)).not.toContain(content);
    });
  });

  describe('reindex (AC-40, AC-41)', () => {
    /** A git double whose sync runs a hook first, so a test can change the clone like a real fetch does. */
    class HookGit extends MockGitClient {
      /** Syncs that have begun, counted before the hook runs (`syncs` is filled after it). */
      started = 0;
      hook: (repo: { owner: string; name: string }) => Promise<void> = async () => {};
      override async sync(repo: { owner: string; name: string }, branch: string) {
        this.started++;
        await this.hook(repo);
        return super.sync(repo, branch);
      }
    }
    let rgit: HookGit;
    let rapp: Awaited<ReturnType<typeof buildApp>>;
    const post = (repoId: string) => rapp.inject({ method: 'POST', url: `/repos/${repoId}/context/reindex` });
    const refreshJobs = async (repoId: string) =>
      (await pg.handle.db.select().from(t.jobs).where(eq(t.jobs.kind, REFRESH_JOB_KIND))).filter(
        (j) => (j.payload as { repoId?: string }).repoId === repoId,
      );

    beforeAll(async () => {
      rgit = new HookGit();
      rapp = await buildApp({
        config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git: rgit,
          secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'test-key' }),
          llm: { openrouter: llm, openai: llm },
        },
      });
      // The real refresh handler would index the temp clone; only the enqueue is under test.
      rapp.container.jobs.register(REFRESH_JOB_KIND, async () => {});
    });
    afterAll(async () => {
      await rapp?.close();
    });
    beforeEach(() => {
      rgit.hook = async () => {};
      rgit.syncs.length = 0;
      rgit.started = 0;
    });

    it('lists a document that only exists after the sync, replaces a local edit, enqueues one refresh', async () => {
      const repo = await newRepo({ 'docs/a.md': 'from GitHub\n' }, { job: 'done' });
      await writeFile(join(repo.clone, 'docs/a.md'), 'local edit\n');
      rgit.hook = async () => {
        await writeFile(join(repo.clone, 'docs/a.md'), 'from GitHub\n');
        await mkdir(join(repo.clone, 'specs'), { recursive: true });
        await writeFile(join(repo.clone, 'specs/new.md'), '# New\n');
      };
      const callsBefore = llm.calls.length;
      const res = await post(repo.id);
      expect(res.statusCode).toBe(200);
      const body = res.json() as ProjectContextList;
      expect(body.state).toBe('ok');
      expect(body.docs.map((x) => x.path)).toEqual(['docs/a.md', 'specs/new.md']);
      expect(await readFile(join(repo.clone, 'docs/a.md'), 'utf8')).toBe('from GitHub\n');
      expect(rgit.syncs).toHaveLength(1);
      expect(rgit.syncs[0]?.branch).toBe('main');
      expect(await refreshJobs(repo.id)).toHaveLength(1);
      expect(llm.calls.length).toBe(callsBefore);
    });

    it('answers 409 without a finished clone and starts no sync', async () => {
      const noPath = await newRepo({}, { clone: false });
      const running = await newRepo({ 'docs/a.md': 'x' }, { job: 'running' });
      for (const repo of [noPath, running]) {
        const res = await post(repo.id);
        expect(res.statusCode).toBe(409);
        expect(await refreshJobs(repo.id)).toHaveLength(0);
      }
      expect(rgit.started).toBe(0);
    });

    it('answers 404 for a repository of another workspace and starts no sync', async () => {
      const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' } as typeof t.workspaces.$inferInsert).returning();
      if (!other) throw new Error('workspace not inserted');
      const [foreign] = await pg.handle.db
        .insert(t.repos)
        .values({ workspaceId: other.id, owner: 'x', name: 'foreign', fullName: 'x/foreign', clonePath: outside })
        .returning({ id: t.repos.id });
      if (!foreign) throw new Error('repo not inserted');
      const res = await post(foreign.id);
      expect(res.statusCode).toBe(404);
      expect(rgit.started).toBe(0);
    });

    it('answers 502 on a failed sync, leaks no credential and enqueues no refresh', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' }, { job: 'done' });
      const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
      rgit.hook = async () => {
        throw new Error(`fetch failed: https://x-access-token:${token}@github.com/acme/r.git`);
      };
      const res = await post(repo.id);
      expect(res.statusCode).toBe(502);
      expect(res.body).not.toContain(token);
      expect(await refreshJobs(repo.id)).toHaveLength(0);
    });

    it('joins a running sync: two concurrent requests start one sync', async () => {
      const repo = await newRepo({ 'docs/a.md': 'x' }, { job: 'done' });
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      rgit.hook = () => gate;
      // Each request reads the clone state once, before it reaches the join. A resolved read
      // is the observable fact that a request has passed its repo and clone checks.
      const latestByRepo = rapp.container.jobsRepo.latestByRepo.bind(rapp.container.jobsRepo);
      let passedCloneCheck = 0;
      const spy = vi.spyOn(rapp.container.jobsRepo, 'latestByRepo').mockImplementation(async (...args) => {
        const rows = await latestByRepo(...args);
        passedCloneCheck++;
        return rows;
      });
      try {
        const first = post(repo.id);
        const second = post(repo.id);
        await vi.waitFor(() => expect(rgit.started).toBe(1));
        await vi.waitFor(() => expect(passedCloneCheck).toBe(2));
        // vi.waitFor polls on a timer, so the second request's continuation (the join) has run too.
        expect(rgit.started).toBe(1);
        release();
        const [a, b] = await Promise.all([first, second]);
        expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
      } finally {
        release();
        spy.mockRestore();
      }
      expect(rgit.started).toBe(1);
      expect(rgit.syncs).toHaveLength(1);
      expect(await refreshJobs(repo.id)).toHaveLength(1);
    });

    it('the 11th reindex POST in a minute answers 429; the first ten do not', async () => {
      // The global rate-limit plugin is off under NODE_ENV=test: a second app with it on.
      const limited = await buildApp({
        config: {
          ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
          nodeEnv: 'development',
          logLevel: 'silent',
        },
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git: rgit,
          secrets: new MockSecretsProvider({ OPENROUTER_API_KEY: 'test-key' }),
          llm: { openrouter: llm, openai: llm },
        },
      });
      try {
        // An unknown repo id: the first ten answer 404 and start no sync.
        const url = `/repos/${randomUUID()}/context/reindex`;
        const codes: number[] = [];
        for (let i = 0; i < 11; i++) codes.push((await limited.inject({ method: 'POST', url })).statusCode);
        expect(codes.slice(0, 10)).toEqual(Array(10).fill(404));
        expect(codes[10]).toBe(429);
        expect(rgit.started).toBe(0);
      } finally {
        await limited.close();
      }
    });
  });

  describe('no other method (AC-29)', () => {
    it('POST, DELETE and PATCH on the context routes answer 404', async () => {
      const repo = await newRepo({ 'docs/a.md': 'keep' });
      for (const method of ['POST', 'DELETE', 'PATCH'] as const) {
        for (const url of [`/repos/${repo.id}/context`, `/repos/${repo.id}/context/file`]) {
          const res = await app.inject({ method, url, payload: { path: 'docs/new.md', content: 'x' } });
          expect(res.statusCode, `${method} ${url}`).toBe(404);
        }
      }
      expect(await snapshot(repo.clone)).toEqual({ 'docs/a.md': Buffer.from('keep').toString('base64') });
    });
  });
});
