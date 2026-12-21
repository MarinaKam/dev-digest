import { randomUUID } from 'node:crypto';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { readRunTrace, waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockLLMProvider, MockEmbedder, MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(
    structured: unknown,
    provider: 'openai' | 'anthropic' = 'openai',
    llmOpts: { costUsd?: number | null } = {},
  ) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        // No real GitHub: the PR list of these fake repos must not depend on a local token.
        github: new MockGitHubClient({ pulls: [] }),
        git: new MockGitClient({ diff: DIFF }),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured, ...llmOpts }),
        },
      },
    });
  }

  it('persists disjoint selected-agent parents and rejects invalid selections before writes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agentIds: string[] = [];
    for (const name of ['Comparison one', 'Comparison two']) {
      const response = await app.inject({ method: 'POST', url: '/agents', payload: {
        name, provider: 'openai', model: 'gpt-4.1', system_prompt: 'Review the diff.', enabled: true,
      } });
      expect(response.statusCode).toBe(201);
      agentIds.push(response.json().id);
    }
    for (const ids of [[], [agentIds[0], agentIds[0]], [agentIds[0], agentIds[0]?.toUpperCase()], ['not-a-uuid']]) {
      const response = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/multi-agent-run`, payload: { agent_ids: ids } });
      expect(response.statusCode).toBe(400);
    }
    const missing = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/multi-agent-run`, payload: { agent_ids: [agentIds[0], randomUUID()] } });
    expect(missing.statusCode).toBe(404);
    expect(await pg.handle.db.select().from(t.multiAgentRuns).where(eq(t.multiAgentRuns.prId, pr.id))).toHaveLength(0);
    expect(await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id))).toHaveLength(0);
    const launches = await Promise.all([agentIds, [agentIds[1]]].map((ids) => app.inject({
      method: 'POST', url: `/pulls/${pr.id}/multi-agent-run`, payload: { agent_ids: ids },
    })));
    for (const response of launches) expect(response.statusCode).toBe(202);
    const firstResponse = launches[0];
    const secondResponse = launches[1];
    if (!firstResponse || !secondResponse) throw new Error('Missing launch response');
    const first = firstResponse.json();
    const second = secondResponse.json();
    expect(first.targets.map((target: { agent_id: string }) => target.agent_id)).toEqual(agentIds);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 3 });
    for (const launch of [first, second]) {
      const result = await app.inject({ method: 'GET', url: `/pulls/${pr.id}/multi-agent?multi_run_id=${launch.id}` });
      expect(result.statusCode).toBe(200);
      expect(result.json().columns.map((column: { run_id: string }) => column.run_id).sort()).toEqual(launch.targets.map((target: { run_id: string }) => target.run_id).sort());
    }
    const other = await setupRepoAndPr(pg.handle.db, workspaceId);
    const mismatch = await app.inject({ method: 'GET', url: `/pulls/${other.pr.id}/multi-agent?multi_run_id=${first.id}` });
    expect(mismatch.statusCode).toBe(404);
    const foreignPr = await app.inject({ method: 'GET', url: `/pulls/${randomUUID()}/multi-agent/latest` });
    expect(foreignPr.statusCode).toBe(404);
    await app.close();
  });

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    const trace = await readRunTrace(app, runId);
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');

    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });

  // ---- Run cost (spec 001) --------------------------------------------------
  type App = Awaited<ReturnType<typeof appWith>>;

  async function makeAgent(app: App) {
    return (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: `Cost-${repoSeq}`, provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();
  }

  async function reviewOnce(app: App, prId: string, agentId: string, expected: number) {
    await app.inject({ method: 'POST', url: `/pulls/${prId}/review`, payload: { agentId } });
    await waitForPrRuns(pg.handle.db, prId, { expected });
  }

  async function listedPr(app: App, repoId: string, prId: string) {
    const list = (await app.inject({ method: 'GET', url: `/repos/${repoId}/pulls` })).json();
    return list.find((p: { id: string }) => p.id === prId);
  }

  it('run cost: a completed run stores its cost; runs, trace and run log expose it; the PR list sums runs', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await makeAgent(app);

    await reviewOnce(app, pr.id, agent.id, 1);
    await reviewOnce(app, pr.id, agent.id, 2);

    const rows = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.status).toBe('done');
      expect(row.costUsd).toBeGreaterThan(0);
    }

    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs).toHaveLength(2);
    for (const run of runs) {
      const row = rows.find((r) => r.id === run.run_id)!;
      expect(run.cost_usd).toBe(row.costUsd);

      const trace = await readRunTrace(app, run.run_id);
      expect(trace.stats.cost_usd).toBe(row.costUsd);
      const usageLine = trace.log.find((l: { msg: string }) => l.msg.startsWith('usage:'));
      expect(usageLine?.msg).toContain(`in=${row.tokensIn} out=${row.tokensOut}`);
      expect(usageLine?.msg).toContain(`cost=$${row.costUsd}`);
    }

    const listed = await listedPr(app, repo.id, pr.id);
    expect(listed.cost_usd).toBeCloseTo(rows[0]!.costUsd! + rows[1]!.costUsd!, 10);
    await app.close();
  });

  it('run cost: a free model stores 0 (not null) and the PR list shows 0', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'openai', { costUsd: 0 });
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await makeAgent(app);
    await reviewOnce(app, pr.id, agent.id, 1);

    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(row!.status).toBe('done');
    expect(row!.costUsd).toBe(0);
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBe(0);
    await app.close();
  });

  it('run cost: an unknown price stores null and the PR list shows null (not 0)', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'openai', { costUsd: null });
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await makeAgent(app);
    await reviewOnce(app, pr.id, agent.id, 1);

    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(row!.status).toBe('done');
    expect(row!.costUsd).toBeNull();
    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs[0].cost_usd).toBeNull();
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBeNull();
    await app.close();
  });

  it('run cost: a failed run stores no cost and does not count in the PR list', async () => {
    // A fixture that fails the Review schema makes the mock model call throw.
    const app = await appWith({ not: 'a review' });
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = await makeAgent(app);
    await reviewOnce(app, pr.id, agent.id, 1);

    const [row] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pr.id));
    expect(row!.status).toBe('failed');
    expect(row!.costUsd).toBeNull();
    const trace = await readRunTrace(app, row!.id);
    expect(trace.stats.cost_usd).toBeNull();
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBeNull();
    await app.close();
  });

  it('run cost: the PR list counts completed runs only, even if another run carries a cost', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const base = { workspaceId, prId: pr.id, provider: 'openai', model: 'gpt-4.1' };
    await pg.handle.db.insert(t.agentRuns).values([
      { ...base, status: 'done', costUsd: 0.01 },
      { ...base, status: 'done', costUsd: 0.02 },
      { ...base, status: 'done', costUsd: null },
      { ...base, status: 'running', costUsd: 0.5 },
      { ...base, status: 'failed', costUsd: 0.5 },
      { ...base, status: 'cancelled', costUsd: 0.5 },
    ]);
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBeCloseTo(0.03, 10);
    await app.close();
  });

  it('run cost: a PR whose only costed runs are not completed lists a null cost', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const base = { workspaceId, prId: pr.id, provider: 'openai', model: 'gpt-4.1' };
    await pg.handle.db.insert(t.agentRuns).values([
      { ...base, status: 'running', costUsd: 0.5 },
      { ...base, status: 'failed', costUsd: 0.5 },
    ]);
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBeNull();
    await app.close();
  });

  it('review in progress: the PR list counts runs that are still running, and only those', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    expect((await listedPr(app, repo.id, pr.id)).active_runs).toBe(0);
    const base = { workspaceId, prId: pr.id, provider: 'openai', model: 'gpt-4.1' };
    await pg.handle.db.insert(t.agentRuns).values([
      { ...base, status: 'running' },
      { ...base, status: 'running' },
      { ...base, status: 'done' },
      { ...base, status: 'failed' },
      { ...base, status: 'cancelled' },
    ]);
    expect((await listedPr(app, repo.id, pr.id)).active_runs).toBe(2);
    await app.close();
  });

  it('findings on the PR list: counts per severity come from the latest review of an agent; null until reviewed', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    expect((await listedPr(app, repo.id, pr.id)).findings_by_severity).toBeNull();

    const finding = (reviewId: string, severity: string) => ({
      reviewId,
      file: 'src/a.ts',
      startLine: 1,
      endLine: 1,
      severity,
      category: 'bug',
      title: `${severity} finding`,
      rationale: 'because',
      confidence: 0.9,
    });
    const review = { workspaceId, prId: pr.id, kind: 'review' as const, verdict: 'comment' };
    const [older] = await pg.handle.db
      .insert(t.reviews)
      .values({ ...review, createdAt: new Date('2026-01-01T00:00:00Z') })
      .returning();
    await pg.handle.db
      .insert(t.findings)
      .values([finding(older!.id, 'CRITICAL'), finding(older!.id, 'CRITICAL'), finding(older!.id, 'CRITICAL')]);
    const [latest] = await pg.handle.db
      .insert(t.reviews)
      .values({ ...review, createdAt: new Date('2026-02-01T00:00:00Z') })
      .returning();
    await pg.handle.db
      .insert(t.findings)
      .values([finding(latest!.id, 'CRITICAL'), finding(latest!.id, 'WARNING'), finding(latest!.id, 'WARNING')]);

    expect((await listedPr(app, repo.id, pr.id)).findings_by_severity).toEqual({
      CRITICAL: 1,
      WARNING: 2,
      SUGGESTION: 0,
    });
    await app.close();
  });

  it('findings on the PR list: the latest reviews of different agents are added up', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    // reviews.agent_id carries no foreign key, so two ids stand in for two agents.
    const general = { id: randomUUID() };
    const security = { id: randomUUID() };
    const finding = (reviewId: string, severity: string) => ({
      reviewId,
      file: 'src/a.ts',
      startLine: 1,
      endLine: 1,
      severity,
      category: 'bug',
      title: `${severity} finding`,
      rationale: 'because',
      confidence: 0.9,
    });
    const review = (agentId: string, createdAt: string) => ({
      workspaceId,
      prId: pr.id,
      agentId,
      kind: 'review' as const,
      verdict: 'comment',
      createdAt: new Date(createdAt),
    });
    const [superseded, generalLatest, securityLatest] = await pg.handle.db
      .insert(t.reviews)
      .values([
        review(general.id, '2026-01-01T00:00:00Z'),
        review(general.id, '2026-02-01T00:00:00Z'),
        review(security.id, '2026-01-15T00:00:00Z'),
      ])
      .returning();
    await pg.handle.db.insert(t.findings).values([
      finding(superseded!.id, 'SUGGESTION'),
      finding(generalLatest!.id, 'WARNING'),
      finding(securityLatest!.id, 'CRITICAL'),
      finding(securityLatest!.id, 'WARNING'),
    ]);
    expect((await listedPr(app, repo.id, pr.id)).findings_by_severity).toEqual({
      CRITICAL: 1,
      WARNING: 2,
      SUGGESTION: 0,
    });
    await app.close();
  });

  it('findings on the PR list: a review without findings lists zeros, not null', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: pr.id, kind: 'review', verdict: 'approve' });
    expect((await listedPr(app, repo.id, pr.id)).findings_by_severity).toEqual({
      CRITICAL: 0,
      WARNING: 0,
      SUGGESTION: 0,
    });
    await app.close();
  });

  it('run cost: a PR with no runs lists a null cost', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { repo, pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    expect((await listedPr(app, repo.id, pr.id)).cost_usd).toBeNull();
    await app.close();
  });
});
