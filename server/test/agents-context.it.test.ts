import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[agents-context] Docker not available — skipping integration tests.');
}

function must<T>(value: T | undefined): T {
  if (value === undefined) throw new Error('expected a value');
  return value;
}

const DOC_A = 'specs/ctx-alpha.md';
const DOC_B = 'docs/ctx-beta.md';
const DOC_C = 'insights/ctx-gamma.md';

/**
 * Agent attachment list: `PUT/GET /agents/:id/context`. The list lives in
 * `agents.context_paths`, outside versioning (AC-30); path rules answer 400
 * (AC-15); `inherited` lists enabled linked skills only (AC-14).
 */
d('/agents/:id/context', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient() },
    });
  }

  const createBody = {
    name: 'Ctx Attach Agent',
    provider: 'openai' as const,
    model: 'gpt-4o-mini',
    system_prompt: 'Review the diff.',
  };

  async function newAgent(app: Awaited<ReturnType<typeof makeApp>>, name: string) {
    const res = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: { ...createBody, name },
    });
    expect(res.statusCode).toBe(201);
    return res.json().id as string;
  }

  const put = (app: Awaited<ReturnType<typeof makeApp>>, id: string, paths: string[]) =>
    app.inject({ method: 'PUT', url: `/agents/${id}/context`, payload: { paths } });
  const get = (app: Awaited<ReturnType<typeof makeApp>>, id: string) =>
    app.inject({ method: 'GET', url: `/agents/${id}/context` });

  it('keeps the order; a third check is third; the column holds paths only (AC-12)', async () => {
    const app = await makeApp();
    const id = await newAgent(app, 'ctx-order-agent');

    expect((await get(app, id)).json()).toEqual({ paths: [], inherited: [] });

    const res = await put(app, id, [DOC_B, DOC_A, DOC_C]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ paths: [DOC_B, DOC_A, DOC_C], inherited: [] });
    expect((await get(app, id)).json().paths).toEqual([DOC_B, DOC_A, DOC_C]);

    // Checking a fourth document later appends: it is last, the others keep their place.
    const next = [DOC_B, DOC_A, DOC_C, 'docs/ctx-delta.md'];
    expect((await put(app, id, next)).json().paths).toEqual(next);

    const [row] = await pg.handle.db
      .select({ paths: t.agents.contextPaths })
      .from(t.agents)
      .where(eq(t.agents.id, id));
    expect(must(row).paths).toEqual(next);
    // Paths only: no document text is stored anywhere in the column.
    expect(must(row).paths.every((p) => p.length < 100 && p.endsWith('.md'))).toBe(true);
    await app.close();
  });

  it('an empty list clears the attachments', async () => {
    const app = await makeApp();
    const id = await newAgent(app, 'ctx-clear-agent');
    await put(app, id, [DOC_A]);
    const res = await put(app, id, []);
    expect(res.statusCode).toBe(200);
    expect((await get(app, id)).json().paths).toEqual([]);
    await app.close();
  });

  it('another workspace sees the agent as 404 on GET and PUT (AC-15)', async () => {
    const { db } = pg.handle;
    const [otherWs] = await db.insert(t.workspaces).values({ name: 'ctx-other' }).returning();
    const foreign = await new AgentsRepository(db).insert({
      workspaceId: must(otherWs).id,
      name: 'ctx-foreign',
      provider: 'openai',
      model: 'gpt-4o-mini',
      systemPrompt: 'x',
    });
    const app = await makeApp();
    expect((await get(app, foreign.id)).statusCode).toBe(404);
    expect((await put(app, foreign.id, [DOC_A])).statusCode).toBe(404);
    const ghost = '00000000-0000-0000-0000-000000000000';
    expect((await put(app, ghost, [DOC_A])).statusCode).toBe(404);
    const repo = new AgentsRepository(db);
    expect(await repo.contextPaths(must(otherWs).id, foreign.id)).toEqual([]);
    await app.close();
  });

  describe('rejected lists answer 400 and store nothing (AC-15, NFR-3)', () => {
    const tooMany = Array.from({ length: 31 }, (_, i) => `docs/ctx-many-${i}.md`);
    const cases: [string, string[]][] = [
      ['unsafe character', ['docs/ctx"b.md']],
      ['parent segment', ['docs/../secret/ctx.md']],
      ['absolute path', ['/etc/docs/ctx.md']],
      ['not markdown', ['docs/ctx-beta.txt']],
      ['glob miss', ['src/ctx-beta.md']],
      ['repeated path', [DOC_A, DOC_A]],
      ['31 paths', tooMany],
      ['513 characters', [`docs/${'a'.repeat(513 - 'docs/.md'.length)}.md`]],
    ];

    it.each(cases)('%s', async (_name, bad) => {
      const app = await makeApp();
      const id = await newAgent(app, `ctx-bad-${_name.replace(/\W+/g, '-')}`);
      await put(app, id, [DOC_A, DOC_B]);

      const res = await put(app, id, bad);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('bad_request');
      expect((await get(app, id)).json().paths).toEqual([DOC_A, DOC_B]);
      await app.close();
    });

    it('a body that is not an array stays 422', async () => {
      const app = await makeApp();
      const id = await newAgent(app, 'ctx-shape-agent');
      const res = await app.inject({
        method: 'PUT',
        url: `/agents/${id}/context`,
        payload: { paths: 'docs/ctx-beta.md' },
      });
      expect(res.statusCode).toBe(422);
      await app.close();
    });
  });

  it('PUT does not bump the version or add a snapshot; a later edit snapshots no context_paths (AC-30)', async () => {
    const app = await makeApp();
    const id = await newAgent(app, 'ctx-version-kept');
    const before = (await app.inject({ method: 'GET', url: `/agents/${id}` })).json();
    const versionsBefore = (
      await app.inject({ method: 'GET', url: `/agents/${id}/versions` })
    ).json();

    expect((await put(app, id, [DOC_A, DOC_B])).statusCode).toBe(200);

    const after = (await app.inject({ method: 'GET', url: `/agents/${id}` })).json();
    const versionsAfter = (
      await app.inject({ method: 'GET', url: `/agents/${id}/versions` })
    ).json();
    expect(after.version).toBe(before.version);
    expect(versionsAfter).toEqual(versionsBefore);
    expect(after).not.toHaveProperty('context_paths');

    // A later config edit snapshots the config without the attachment list.
    const edited = await app.inject({
      method: 'PUT',
      url: `/agents/${id}`,
      payload: { model: 'gpt-4o' },
    });
    expect(edited.json().version).toBe(before.version + 1);
    expect(edited.json()).not.toHaveProperty('context_paths');
    const versions = (await app.inject({ method: 'GET', url: `/agents/${id}/versions` })).json();
    expect(versions).toHaveLength(2);
    for (const v of versions) {
      expect(JSON.stringify(v.config)).not.toContain('context_paths');
      expect(JSON.stringify(v.config)).not.toContain(DOC_A);
    }
    // The list survives the config edit.
    expect((await get(app, id)).json().paths).toEqual([DOC_A, DOC_B]);
    await app.close();
  });

  it('inherited lists enabled linked skills only, in link order (AC-14)', async () => {
    const { db } = pg.handle;
    const [ws] = await db.select({ id: t.workspaces.id }).from(t.workspaces).where(eq(t.workspaces.name, 'default'));
    const mk = async (name: string, enabled: boolean, contextPaths: string[]) =>
      must(
        (
          await db
          .insert(t.skills)
          .values({
            workspaceId: must(ws).id,
            name,
            description: 'd',
            type: 'custom',
            source: 'manual',
            body: 'b',
            enabled,
            contextPaths,
          })
          .returning({ id: t.skills.id })
        )[0],
      ).id;
    const second = await mk('ctx-inh-second', true, ['docs/ctx-s2.md']);
    const off = await mk('ctx-inh-disabled', false, ['docs/ctx-off.md']);
    const first = await mk('ctx-inh-first', true, ['docs/ctx-s1a.md', 'docs/ctx-s1b.md']);
    await mk('ctx-inh-unlinked', true, ['docs/ctx-unlinked.md']);

    const app = await makeApp();
    const id = await newAgent(app, 'ctx-inherit-agent');
    const link = await app.inject({
      method: 'POST',
      url: `/agents/${id}/skills`,
      payload: { skill_ids: [first, off, second] },
    });
    expect(link.statusCode).toBe(200);

    const res = await put(app, id, [DOC_A]);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      paths: [DOC_A],
      inherited: [
        { path: 'docs/ctx-s1a.md', skill: 'ctx-inh-first' },
        { path: 'docs/ctx-s1b.md', skill: 'ctx-inh-first' },
        { path: 'docs/ctx-s2.md', skill: 'ctx-inh-second' },
      ],
    });
    expect((await get(app, id)).json()).toEqual(res.json());
    await app.close();
  });

  it('enabledPromptContextPaths: disabled agent and disabled skill excluded, other workspace excluded', async () => {
    const { db } = pg.handle;
    const repo = new AgentsRepository(db);
    const [ws] = await db.insert(t.workspaces).values({ name: 'ctx-enabled-ws' }).returning();
    const [other] = await db.insert(t.workspaces).values({ name: 'ctx-enabled-other' }).returning();
    const wsId = must(ws).id;
    const otherId = must(other).id;
    const mkAgent = (workspaceId: string, name: string, enabled: boolean, paths: string[]) =>
      repo.insert({ workspaceId, name, provider: 'openai', model: 'gpt-4o-mini', systemPrompt: 'x', enabled }).then(async (a) => {
        await repo.setContextPaths(workspaceId, a.id, paths);
        return a;
      });
    const mkSkill = async (workspaceId: string, name: string, enabled: boolean, contextPaths: string[]) =>
      must(
        (
          await db
            .insert(t.skills)
            .values({ workspaceId, name, description: 'd', type: 'custom', source: 'manual', body: 'b', enabled, contextPaths })
            .returning({ id: t.skills.id })
        )[0],
      ).id;

    const on = await mkAgent(wsId, 'ctx-en-on', true, ['docs/en-agent.md']);
    const off = await mkAgent(wsId, 'ctx-en-off', false, ['docs/en-off-agent.md']);
    const foreign = await mkAgent(otherId, 'ctx-en-foreign', true, ['docs/en-foreign.md']);
    const skillOn = await mkSkill(wsId, 'ctx-en-skill-on', true, ['docs/en-skill.md']);
    const skillOff = await mkSkill(wsId, 'ctx-en-skill-off', false, ['docs/en-skill-off.md']);
    const skillForeign = await mkSkill(otherId, 'ctx-en-skill-foreign', true, ['docs/en-skill-foreign.md']);
    await db.insert(t.agentSkills).values([
      { agentId: on.id, skillId: skillOn, order: 0 },
      { agentId: on.id, skillId: skillOff, order: 1 },
      { agentId: off.id, skillId: skillOn, order: 0 },
      { agentId: foreign.id, skillId: skillForeign, order: 0 },
    ]);

    expect(await repo.enabledPromptContextPaths(wsId)).toEqual({
      agents: [['docs/en-agent.md']],
      skills: [['docs/en-skill.md']],
    });
    expect(await repo.enabledPromptContextPaths('00000000-0000-0000-0000-000000000000')).toEqual({
      agents: [],
      skills: [],
    });
  });

  it('deleting the agent removes its list with the row (EC-12)', async () => {
    const app = await makeApp();
    const id = await newAgent(app, 'ctx-delete-agent');
    await put(app, id, [DOC_A]);
    expect((await app.inject({ method: 'DELETE', url: `/agents/${id}` })).statusCode).toBe(200);
    expect((await get(app, id)).statusCode).toBe(404);
    await app.close();
  });
});
