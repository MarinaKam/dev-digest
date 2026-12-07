import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

/**
 * Skill attachment list (Project Context): ordered paths stored on the skill,
 * outside versioning. PUT replaces the whole list, 404 before 400, a bad list
 * leaves the stored one untouched, no version bump, no `context_paths` in the
 * skill DTO, and the list goes with the skill.
 */
d('skills context attachments', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    app = await buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  let n = 0;
  const newSkill = async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/skills',
      payload: {
        name: `ctx-attach-skill-${++n}`,
        description: 'Fixture skill for the attachment list.',
        type: 'rubric',
        body: 'Check each branch.',
      },
    });
    expect(res.statusCode).toBe(200);
    return (res.json() as { id: string }).id;
  };
  const put = (id: string, paths: unknown) =>
    app.inject({ method: 'PUT', url: `/skills/${id}/context`, payload: { paths } });
  const get = (id: string) => app.inject({ method: 'GET', url: `/skills/${id}/context` });
  const storedPaths = async (id: string) => (await get(id)).json() as { paths: string[] };

  it('a new skill has an empty list', async () => {
    const id = await newSkill();
    const res = await get(id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: [] });
  });

  it('keeps the order; a third check is third; an appended path goes last', async () => {
    const id = await newSkill();
    const first = ['docs/b.md', 'specs/a.md', 'insights/c.md'];
    const res = await put(id, first);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: first });
    expect(await storedPaths(id)).toEqual({ paths: first });

    const appended = [...first, 'docs/d.md'];
    expect((await put(id, appended)).statusCode).toBe(200);
    expect(await storedPaths(id)).toEqual({ paths: appended });
  });

  it('replaces the whole list, and an empty list clears it', async () => {
    const id = await newSkill();
    await put(id, ['docs/a.md', 'docs/b.md']);
    expect((await put(id, ['docs/b.md'])).statusCode).toBe(200);
    expect(await storedPaths(id)).toEqual({ paths: ['docs/b.md'] });
    expect((await put(id, [])).statusCode).toBe(200);
    expect(await storedPaths(id)).toEqual({ paths: [] });
  });

  it('the column holds paths only', async () => {
    const id = await newSkill();
    await put(id, ['docs/a.md']);
    const [row] = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, id));
    expect(row?.contextPaths).toEqual(['docs/a.md']);
  });

  it('404 for an unknown skill, on GET and on PUT (even with a bad list)', async () => {
    const missing = '00000000-0000-4000-8000-000000000000';
    expect((await get(missing)).statusCode).toBe(404);
    expect((await put(missing, ['docs/a.md'])).statusCode).toBe(404);
    expect((await put(missing, ['../x.md'])).statusCode).toBe(404);
  });

  it('422 for a malformed body', async () => {
    const id = await newSkill();
    expect((await put(id, 'docs/a.md')).statusCode).toBe(422);
    expect((await put(id, [1])).statusCode).toBe(422);
  });

  const bad: [string, string[]][] = [
    ['an unsafe path (NUL)', ['docs/a\u0000.md']],
    ['a parent segment', ['docs/../secret.md']],
    ['an absolute path', ['/etc/docs/a.md']],
    ['not a markdown file', ['docs/a.txt']],
    ['no glob match', ['src/a.md']],
    ['a repeated path', ['docs/a.md', 'docs/a.md']],
    ['31 paths', Array.from({ length: 31 }, (_, i) => `docs/f${i}.md`)],
    ['a 513-character path', [`docs/${'a'.repeat(513 - 'docs/.md'.length)}.md`]],
  ];
  it.each(bad)('400 for %s, and the stored list is unchanged', async (_name, paths) => {
    const id = await newSkill();
    const keep = ['docs/keep.md'];
    expect((await put(id, keep)).statusCode).toBe(200);
    const res = await put(id, paths);
    expect(res.statusCode).toBe(400);
    expect(await storedPaths(id)).toEqual({ paths: keep });
  });

  it('accepts 30 paths and a 512-character path', async () => {
    const id = await newSkill();
    const thirty = Array.from({ length: 30 }, (_, i) => `docs/f${i}.md`);
    expect((await put(id, thirty)).statusCode).toBe(200);
    const long = [`docs/${'a'.repeat(512 - 'docs/.md'.length)}.md`];
    expect((await put(id, long)).statusCode).toBe(200);
  });

  it('does not bump the version or add a versions row; a later body edit snapshots the body only', async () => {
    const id = await newSkill();
    const versionsBefore = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect((await put(id, ['docs/a.md', 'specs/b.md'])).statusCode).toBe(200);

    const skill = (await app.inject({ method: 'GET', url: `/skills/${id}` })).json() as { version: number };
    expect(skill.version).toBe(1);
    const versionsAfter = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json();
    expect(versionsAfter).toEqual(versionsBefore);

    const edit = await app.inject({ method: 'PUT', url: `/skills/${id}`, payload: { body: 'New body.' } });
    expect((edit.json() as { version: number }).version).toBe(2);
    expect(await storedPaths(id)).toEqual({ paths: ['docs/a.md', 'specs/b.md'] });
    const versions = (await app.inject({ method: 'GET', url: `/skills/${id}/versions` })).json() as Record<
      string,
      unknown
    >[];
    expect(versions).toHaveLength(2);
    for (const v of versions) expect(v).not.toHaveProperty('context_paths');
  });

  it('GET /skills/:id and the list carry no context_paths field', async () => {
    const id = await newSkill();
    await put(id, ['docs/a.md']);
    const one = (await app.inject({ method: 'GET', url: `/skills/${id}` })).json() as Record<string, unknown>;
    expect(one).not.toHaveProperty('context_paths');
    const list = (await app.inject({ method: 'GET', url: '/skills' })).json() as Record<string, unknown>[];
    for (const s of list) expect(s).not.toHaveProperty('context_paths');
  });

  it('the list is gone with the deleted skill', async () => {
    const id = await newSkill();
    await put(id, ['docs/a.md']);
    expect((await app.inject({ method: 'DELETE', url: `/skills/${id}` })).statusCode).toBe(200);
    expect((await get(id)).statusCode).toBe(404);
    const rows = await pg.handle.db.select().from(t.skills).where(eq(t.skills.id, id));
    expect(rows).toHaveLength(0);
  });
});
