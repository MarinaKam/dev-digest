import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const TEST_QUALITY = [
  'uncovered-branch-detector',
  'edge-case-coverage',
  'mock-overuse-gate',
  'flaky-test-patterns',
];

const API_CONTRACT = ['breaking-change', 'response-schema', 'semver-discipline', 'deprecation-policy'];

/**
 * The seed adds the skill-driven Test Quality and API Contract reviewers and
 * links their skills, idempotently.
 */
d('seed: the skill-driven reviewers', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function linkedNames(agentName: string): Promise<string[]> {
    const rows = await pg.handle.db
      .select({ name: t.skills.name })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(eq(t.agents.name, agentName))
      .orderBy(asc(t.agentSkills.order));
    return rows.map((r) => r.name);
  }

  it('seeding twice leaves 5 agents, 8 skills, 8 links and 8 versions', async () => {
    const db = pg.handle.db;
    expect(await db.select().from(t.agents)).toHaveLength(5);
    expect(await db.select().from(t.skills)).toHaveLength(8);
    expect(await db.select().from(t.agentSkills)).toHaveLength(8);
    expect(await db.select().from(t.skillVersions)).toHaveLength(8);
  });

  it('links the Test Quality skills in order', async () => {
    expect(await linkedNames('Test Quality Reviewer')).toEqual(TEST_QUALITY);
  });

  it('seeds one API Contract Reviewer with its 4 skills linked in order', async () => {
    const db = pg.handle.db;
    const agents = await db.select().from(t.agents).where(eq(t.agents.name, 'API Contract Reviewer'));
    expect(agents).toHaveLength(1);
    expect(agents[0]).toMatchObject({ enabled: true, provider: 'openrouter', version: 1 });
    expect(agents[0]?.systemPrompt).toContain('# Role');
    expect(await linkedNames('API Contract Reviewer')).toEqual(API_CONTRACT);
  });

  it('does not seed the old API Contract skills of the L02 lab', async () => {
    const db = pg.handle.db;
    expect(await db.select().from(t.skills).where(eq(t.skills.name, 'response-shape-compat'))).toHaveLength(0);
  });

  it('every seeded skill is enabled, manual, v1, with a description within 1024 characters', async () => {
    const skills = await pg.handle.db.select().from(t.skills);
    for (const s of skills) {
      expect(s).toMatchObject({ enabled: true, source: 'manual', version: 1 });
      expect(s.description.length).toBeGreaterThan(0);
      expect(s.description.length).toBeLessThanOrEqual(1024);
      expect(s.body.length).toBeLessThanOrEqual(20_000);
    }
  });
});

/** A seed that fails while linking an agent's skills leaves no half-made agent behind. */
d('seed: an agent and its skills are created together', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('a failure on the links rolls the agent back, and the next seed completes it', async () => {
    const sql = pg.handle.sql;
    await sql.unsafe(
      "create function fault_links() returns trigger language plpgsql as $$ begin raise exception 'injected fault'; end $$; " +
        'create trigger fault_links before insert on agent_skills for each row execute function fault_links();',
    );
    await expect(seed(pg.handle.db)).rejects.toThrow();
    await sql.unsafe('drop trigger fault_links on agent_skills; drop function fault_links();');
    const half = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'Test Quality Reviewer'));
    expect(half).toHaveLength(0);

    await seed(pg.handle.db);
    const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, 'Test Quality Reviewer'));
    if (!agent) throw new Error('agent not seeded');
    const links = await pg.handle.db.select().from(t.agentSkills).where(eq(t.agentSkills.agentId, agent.id));
    expect(links).toHaveLength(4);
  });
});

/** A reseed (dev.sh seeds on every start) keeps what the user changed. Own database: it mutates. */
d('seed: a reseed keeps the user changes', () => {
  let pg: PgFixture;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function linkedNames(agentName: string): Promise<string[]> {
    const rows = await pg.handle.db
      .select({ name: t.skills.name })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agentSkills.agentId, t.agents.id))
      .innerJoin(t.skills, eq(t.agentSkills.skillId, t.skills.id))
      .where(eq(t.agents.name, agentName))
      .orderBy(asc(t.agentSkills.order));
    return rows.map((r) => r.name);
  }

  it('a reseed keeps the user unlinking and deleting seeded skills', async () => {
    const db = pg.handle.db;
    const [agent] = await db.select().from(t.agents).where(eq(t.agents.name, 'Test Quality Reviewer'));
    if (!agent) throw new Error('agent not seeded');
    await db.delete(t.agentSkills).where(eq(t.agentSkills.agentId, agent.id));
    await db.delete(t.skills).where(eq(t.skills.name, 'flaky-test-patterns'));
    await seed(db);
    expect(await linkedNames('Test Quality Reviewer')).toEqual([]);
    expect(await db.select().from(t.skills).where(eq(t.skills.name, 'flaky-test-patterns'))).toHaveLength(0);
  });

  it('a reseed leaves an API Contract Reviewer built in the UI and its skills as they are', async () => {
    const db = pg.handle.db;
    const [agent] = await db.select().from(t.agents).where(eq(t.agents.name, 'API Contract Reviewer'));
    if (!agent) throw new Error('agent not seeded');
    // What the L02 homework left behind: the agent and skills of those names, edited by hand.
    await db.update(t.agents).set({ systemPrompt: 'built in the UI' }).where(eq(t.agents.id, agent.id));
    await db.update(t.skills).set({ body: 'user body' }).where(eq(t.skills.name, 'breaking-change'));
    await db.delete(t.agentSkills).where(eq(t.agentSkills.agentId, agent.id));
    await seed(db);

    const agents = await db.select().from(t.agents).where(eq(t.agents.name, 'API Contract Reviewer'));
    expect(agents.map((a) => a.systemPrompt)).toEqual(['built in the UI']);
    expect(await linkedNames('API Contract Reviewer')).toEqual([]);
    const skills = await db.select().from(t.skills).where(eq(t.skills.name, 'breaking-change'));
    expect(skills.map((s) => s.body)).toEqual(['user body']);
  });
});
