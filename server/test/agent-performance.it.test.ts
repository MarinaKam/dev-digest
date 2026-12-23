import Fastify, { type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler } from 'fastify-type-provider-zod';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { AgentPerf, AgentStats, PerformanceRuns } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import agentPerformanceRoutes from '../src/modules/agent-performance/routes.js';
import { AgentPerformanceRepository } from '../src/modules/agent-performance/repository.js';
import type { Container } from '../src/platform/container.js';
import { getRunTrace } from '../src/modules/reviews/repository/run.repo.js';
import { AppError } from '../src/platform/errors.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const from = '2026-01-01T00:00:00.000Z';
const to = '2026-02-01T00:00:00.000Z';
const query = new URLSearchParams({ from, to }).toString();
const suite = await dockerAvailable() ? describe : describe.skip;

suite('agent performance read model', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspace = id(1);
  beforeAll(async () => {
    pg = await startPg();
    // The fixture owns this exact fresh container; no host mounts or fixed names.
    console.info(`performance fixture container: ${pg.container.getId()}`);
    const db = pg.handle.sql;
    await db`insert into workspaces(id, name) values (${id(1)}, 'ours'), (${id(2)}, 'foreign')`;
    await db`insert into agents(id, workspace_id, name, provider, model, system_prompt, enabled) values
      (${id(10)}, ${id(1)}, 'Same name', 'openai', 'current', '', true),
      (${id(11)}, ${id(1)}, 'Same name', 'openai', 'current', '', false),
      (${id(12)}, ${id(1)}, 'Zero', 'openai', 'current', '', true),
      (${id(13)}, ${id(2)}, 'Secret agent', 'openai', 'secret', '', true)`;
    await db`insert into repos(id, workspace_id, owner, name, full_name) values
      (${id(20)}, ${id(1)}, 'owner', 'repo', 'owner/repo'), (${id(21)}, ${id(2)}, 'secret', 'repo', 'secret/repo')`;
    await db`insert into pull_requests(id, workspace_id, repo_id, number, title, author, branch, base, head_sha) values
      (${id(30)}, ${id(1)}, ${id(20)}, 7, 'PR', 'a', 'b', 'main', 'sha'),
      (${id(31)}, ${id(2)}, ${id(21)}, 999, 'Secret PR', 'a', 'b', 'main', 'sha')`;
    await db`insert into agent_runs(id, workspace_id, agent_id, pr_id, ran_at, status, source, cost_usd, duration_ms, provider, model, findings_count) values
      (${id(100)}, ${id(1)}, ${id(10)}, ${id(30)}, ${from}, 'done', 'local', 2, 100, 'openai', 'old', 4),
      (${id(101)}, ${id(1)}, ${id(10)}, ${id(30)}, '2026-01-02', 'done', 'local', 0, 0, 'openai', 'free', 0),
      (${id(102)}, ${id(1)}, ${id(10)}, ${id(31)}, '2026-01-03', 'failed', 'local', 999, -1, null, null, null),
      (${id(103)}, ${id(1)}, ${id(11)}, null, '2026-01-04', 'done', 'ci', 3, 200, null, null, 100),
      (${id(104)}, ${id(1)}, null, null, '2026-01-05', 'done', 'local', 0.000001, null, null, null, 0),
      (${id(105)}, ${id(1)}, ${id(13)}, null, '2026-01-06', 'running', 'local', 999, 500, null, null, null),
      (${id(106)}, ${id(2)}, ${id(10)}, ${id(31)}, '2026-01-07', 'done', 'local', 999, 500, null, null, 50),
      (${id(107)}, ${id(1)}, ${id(10)}, null, ${to}, 'done', 'local', 999, 500, null, null, 50),
      (${id(108)}, ${id(1)}, ${id(11)}, null, '2025-12-31T23:59:59.999Z', 'done', 'local', 999, 500, null, null, 50)`;
    await db`insert into reviews(id, workspace_id, pr_id, agent_id, run_id, kind) values
      (${id(200)}, ${id(1)}, ${id(30)}, ${id(10)}, ${id(100)}, 'review'),
      (${id(201)}, ${id(2)}, ${id(31)}, ${id(10)}, ${id(100)}, 'review'),
      (${id(202)}, ${id(1)}, ${id(30)}, ${id(11)}, ${id(100)}, 'review'),
      (${id(203)}, ${id(1)}, ${id(30)}, ${id(10)}, null, 'review'),
      (${id(204)}, ${id(1)}, ${id(31)}, ${id(10)}, ${id(100)}, 'review')`;
    for (let n = 0; n < 8; n++) {
      await db`insert into findings(id, review_id, file, start_line, end_line, severity, category, title, rationale, confidence, accepted_at, dismissed_at)
        values (${id(300 + n)}, ${id(n < 4 ? 200 : 197 + n)}, 'a.ts', 1, 1,
        ${n === 3 ? 'legacy' : 'WARNING'}, ${n === 3 ? 'legacy' : 'bug'}, 'F', 'R', 1,
        ${n === 0 || n === 3 || n > 3 ? from : null}, ${n === 1 || n === 3 ? from : null})`;
    }
    await db`insert into run_traces(run_id, trace) values (${id(100)}, '{}'), (${id(103)}, '{}')`;
    app = Fastify();
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    app.setErrorHandler((error, _req, reply) => {
      if (error instanceof AppError) return reply.code(error.statusCode).send({ error: { code: error.code } });
      return reply.code(500).send({ error: { code: 'internal_error' } });
    });
    const dependencies = {
      agentPerformanceRepo: new AgentPerformanceRepository(pg.handle.db),
      auth: { currentUser: async () => ({ id: id(3) }), currentWorkspace: async () => ({ id: workspace }) },
    };
    // Any attempted adapter access fails the endpoint, rather than silently calling a provider.
    app.decorate('container', new Proxy(dependencies, { get(target, key) {
      if (key === 'getter' || key === 'setter') return undefined;
      if (!(key in target)) throw new Error(`Unexpected dependency ${String(key)}`);
      return Reflect.get(target, key);
    } }) as unknown as Container);
    await app.register(agentPerformanceRoutes);
    await app.ready();
  });
  afterAll(async () => { await app?.close(); await pg?.stop(); });

  it('AC-2 AC-3 AC-4 AC-5 AC-7 counts each population once and gives identical detail metrics', async () => {
    const response = await app.inject(`/agents/performance?${query}`);
    expect(response.statusCode).toBe(200);
    const result = response.json<AgentPerf>();
    expect(result.summary).toMatchObject({ runs: 6, total_cost_usd: 5.000001, accepted: 1,
      dismissed: 1, decisions: 2, pending: 1, invalid_decisions: 1, findings_total: 4, avg_accept_rate: 0.5,
      most_active_agent_id: id(10), most_active_runs: 3 });
    expect(result.agents).toHaveLength(4);
    expect(result.agents.find((a) => a.agent_id === id(12))).toMatchObject({ runs: 0, total_cost_usd: null, accept_rate: null });
    expect(result.agents.find((a) => a.agent_id === null)).toMatchObject({ runs: 2, total_cost_usd: 0.000001 });
    for (const segments of [result.cost_by_agent, result.cost_by_model]) {
      expect(segments.reduce((sum, s) => sum + s.value, 0)).toBeCloseTo(5.000001, 10);
    }
    const stats = (await app.inject(`/agents/${id(10)}/stats?${query}`)).json<AgentStats>();
    const { provider: _provider, model: _model, trend, ...row } = result.agents[0];
    expect({ ...stats, trend: stats.trend.map((p) => p.value) }).toEqual({ ...row, trend });
    expect(stats).toMatchObject({ avg_cost_usd: 1, avg_latency_ms: 50, avg_findings_per_run: 2,
      coverage: { cost_runs: 2, duration_runs: 2, missing_cost_runs: 1 },
      findings_by_severity: { WARNING: 3, Other: 1 }, findings_by_category: { bug: 3, Other: 1 } });
  });

  it('AC-8 AC-11 scopes metadata and trace availability and rejects foreign/malformed requests', async () => {
    const history = (await app.inject(`/agents/${id(10)}/performance-runs?${query}`)).json<PerformanceRuns>();
    expect(history).toMatchObject({ total: 3, page: 1, page_size: 50 });
    expect(history.items[0]).toMatchObject({ run_id: id(102), pr_id: null, repo_id: null, pr_number: null, cost_usd: null, trace_available: false });
    expect(history.items[2]).toMatchObject({ run_id: id(100), pr_id: id(30), pr_number: 7, trace_available: true });
    const ci = (await app.inject(`/agents/${id(11)}/performance-runs?${query}`)).json<PerformanceRuns>();
    expect(ci.items[0]?.trace_available).toBe(false);
    for (const suffix of ['stats', 'performance-runs']) {
      expect((await app.inject(`/agents/${id(13)}/${suffix}?${query}`)).statusCode).toBe(404);
      expect((await app.inject(`/agents/bad/${suffix}?${query}`)).statusCode).toBe(400);
    }
    expect((await app.inject('/agents/performance?from=bad&to=bad')).statusCode).toBe(400);
    workspace = id(2);
    expect((await app.inject(`/agents/${id(10)}/stats?${query}`)).statusCode).toBe(404);
    workspace = id(1);
    expect(await getRunTrace(pg.handle.db, id(2), id(100))).toBeUndefined();
    expect(await getRunTrace(pg.handle.db, id(1), id(100))).toEqual({});
  });

  it('AC-5 later and reversed decisions change the rate for the original run period', async () => {
    const read = async () => ({
      dashboard: (await app.inject(`/agents/performance?${query}`)).json<AgentPerf>(),
      stats: (await app.inject(`/agents/${id(10)}/stats?${query}`)).json<AgentStats>(),
    });
    const before = await read();
    expect(before.dashboard.summary.avg_accept_rate).toBe(0.5);
    expect(before.stats.accept_rate).toBe(0.5);
    try {
      // The decision is later than the requested run period, but is current stored state.
      await pg.handle.sql`update findings set accepted_at = '2026-03-01', dismissed_at = null where id = ${id(301)}`;
      const accepted = await read();
      expect(accepted.dashboard.summary).toMatchObject({ accepted: 2, dismissed: 0, decisions: 2, avg_accept_rate: 1 });
      expect(accepted.stats).toMatchObject({ accepted: 2, dismissed: 0, decisions: 2, accept_rate: 1 });
      await pg.handle.sql`update findings set accepted_at = null, dismissed_at = '2026-03-02' where id = ${id(301)}`;
      const reversed = await read();
      expect(reversed.dashboard.summary.avg_accept_rate).toBe(0.5);
      expect(reversed.stats.accept_rate).toBe(0.5);
    } finally {
      await pg.handle.sql`update findings set accepted_at = null, dismissed_at = ${from} where id = ${id(301)}`;
    }
  });

  it('AC-8 AC-11 exposes only same-workspace CI metadata for the matching run', async () => {
    const read = async () => (await app.inject(`/agents/${id(11)}/performance-runs?${query}`)).json<PerformanceRuns>();
    expect((await read()).items[0]).toMatchObject({ run_id: id(103), pr_number: null });
    try {
      await pg.handle.sql`insert into ci_run_metadata(id, workspace_id, run_id, repository_id, repo,
        actions_run_id, attempt, reviewed_sha, pr_number, actions_job_url, agent_name, workflow_version, ci_fail_on, fingerprint)
        values (${id(400)}, ${id(1)}, ${id(103)}, 'repository', 'owner/repo', 'action', 1, 'sha', 42,
          'https://example.test/job', 'CI agent', 'v1', 'critical', 'fixture')`;
      expect((await read()).items[0]).toMatchObject({ run_id: id(103), pr_number: 42, pr_id: null, repo_id: null });
      // Mutate authority independently: a matching run ID must not disclose foreign metadata.
      await pg.handle.sql`update ci_run_metadata set workspace_id = ${id(2)}, pr_number = 999 where id = ${id(400)}`;
      expect((await read()).items[0]).toMatchObject({ run_id: id(103), pr_number: null, pr_id: null, repo_id: null });
      // Mutate linkage independently: owned metadata on a different run cannot be substituted.
      await pg.handle.sql`update ci_run_metadata set workspace_id = ${id(1)}, run_id = ${id(106)} where id = ${id(400)}`;
      expect((await read()).items[0]).toMatchObject({ run_id: id(103), pr_number: null });
      const local = (await app.inject(`/agents/${id(10)}/performance-runs?${query}`)).json<PerformanceRuns>();
      expect(local.items.some((run) => run.run_id === id(106) || run.pr_number === 999)).toBe(false);
    } finally {
      await pg.handle.sql`delete from ci_run_metadata where id = ${id(400)}`;
    }
  });

  it('AC-8 bounds history pages and trend with stable timestamp ties', async () => {
    const db = pg.handle.sql;
    await db`insert into agent_runs(id, workspace_id, agent_id, ran_at, status, findings_count)
      select ('00000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, ${id(1)}, ${id(12)},
      '2026-01-10'::timestamptz, 'done', n from generate_series(500, 550) n`;
    const page1 = (await app.inject(`/agents/${id(12)}/performance-runs?${query}`)).json<PerformanceRuns>();
    const page2 = (await app.inject(`/agents/${id(12)}/performance-runs?${query}&page=2`)).json<PerformanceRuns>();
    expect(page1.total).toBe(51);
    expect(page1.items).toHaveLength(50);
    expect(page2.items.map((r) => r.run_id)).toEqual([id(500)]);
    const stats = (await app.inject(`/agents/${id(12)}/stats?${query}`)).json<AgentStats>();
    expect(stats.trend.map((p) => p.value)).toEqual(Array.from({ length: 20 }, (_, i) => 531 + i));
  });

  it('AC-10 repeated reads never write records or use adapters', async () => {
    const before = await pg.handle.sql`select jsonb_agg(to_jsonb(r) order by id) as rows from agent_runs r`;
    for (const path of ['/agents/performance', `/agents/${id(10)}/stats`, `/agents/${id(10)}/performance-runs`]) {
      expect((await app.inject(`${path}?${query}`)).statusCode).toBe(200);
    }
    const after = await pg.handle.sql`select jsonb_agg(to_jsonb(r) order by id) as rows from agent_runs r`;
    expect(after).toEqual(before);
  });

  it('AC-12 keeps all aggregates on the snapshot acquired before a concurrent completion update', async () => {
    const original = pg.handle.db.transaction.bind(pg.handle.db);
    const spy = vi.spyOn(pg.handle.db, 'transaction').mockImplementation((callback, config) => original(async (tx) => {
      const execute = tx.execute.bind(tx);
      let first = true;
      tx.execute = (async (...args: Parameters<typeof execute>) => {
        const value = await execute(...args);
        if (first) {
          first = false;
          await pg.handle.sql`update agent_runs set cost_usd = 42 where id = ${id(100)}`;
        }
        return value;
      }) as typeof tx.execute;
      return callback(tx);
    }, config));
    try {
      const result = (await app.inject(`/agents/performance?${query}`)).json<AgentPerf>();
      expect(result.summary.total_cost_usd).toBeCloseTo(5.000001, 10);
      expect(result.cost_by_model.reduce((sum, s) => sum + s.value, 0)).toBeCloseTo(5.000001, 10);
    } finally {
      spy.mockRestore();
      await pg.handle.sql`update agent_runs set cost_usd = 2 where id = ${id(100)}`;
    }
  });
});
