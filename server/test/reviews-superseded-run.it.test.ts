import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { and, eq } from 'drizzle-orm';
import type { Review, StructuredRequest, StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { readRunTrace } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockEmbedder, MockGitClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { AgentsRepository } from '../src/modules/agents/repository.js';
import { reapStaleRunningRuns } from '../src/modules/reviews/repository/run.repo.js';
import { RESTARTED_RUN_ERROR } from '../src/modules/reviews/constants.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const DIFF = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -1,1 +1,2 @@
 export const a = 1;
+export const b = 2;`;

const REVIEW_FIXTURE: Review = { verdict: 'approve', summary: 'Fine.', score: 95, findings: [] };

/** A model that, while it is "answering", lets the test act on the run. */
class InterruptedLLM extends MockLLMProvider {
  constructor(private whileAnswering: () => Promise<void>) {
    super('openai', { structured: REVIEW_FIXTURE });
  }

  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    await this.whileAnswering();
    return super.completeStructured(req);
  }
}

/**
 * A run whose row stopped being `running` while the model was answering
 * (another API process reaped it on boot, or the user cancelled it) keeps no
 * review. Only a real cancel may be reported as one: a reaped run stays
 * `failed` with the reaper's reason, and its log says the result was discarded.
 */
d('a run that ended elsewhere while the model was answering', () => {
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

  async function insertPull() {
    const name = `superseded-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    if (!repo) throw new Error('repo insert returned no row');
    const [pull] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo.id,
        number: 1,
        title: 'Add b',
        author: 'author',
        branch: 'feat/b',
        base: 'main',
        headSha: 'b1b2b3b4',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'open',
      })
      .returning();
    if (!pull) throw new Error('pull insert returned no row');
    return pull;
  }

  async function runningRunOf(prId: string): Promise<string> {
    const [run] = await pg.handle.db
      .select({ id: t.agentRuns.id })
      .from(t.agentRuns)
      .where(and(eq(t.agentRuns.prId, prId), eq(t.agentRuns.status, 'running')));
    if (!run) throw new Error('no running run');
    return run.id;
  }

  /** Start one review whose model call first runs `whileAnswering`; resolve with its trace. */
  async function reviewInterruptedBy(whileAnswering: (app: Awaited<ReturnType<typeof buildApp>>, prId: string) => Promise<void>) {
    const pull = await insertPull();
    let app: Awaited<ReturnType<typeof buildApp>> | undefined;
    const llm = new InterruptedLLM(async () => {
      if (!app) throw new Error('app not built');
      await whileAnswering(app, pull.id);
    });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { embedder: new MockEmbedder(), git: new MockGitClient({ diff: DIFF }), llm: { openai: llm } },
    });
    const agent = await new AgentsRepository(pg.handle.db).insert({
      workspaceId,
      name: `Superseded Agent ${seq++}`,
      provider: 'openai',
      model: 'gpt-4.1',
      systemPrompt: 'Review the diff.',
    });
    const res = await app.inject({ method: 'POST', url: `/pulls/${pull.id}/review`, payload: { agentId: agent.id } });
    expect(res.statusCode).toBe(200);
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.prId, pull.id));
    if (!run) throw new Error('no agent run was created');
    // The trace is the last thing a run stores, so it marks the run as over.
    const trace = await readRunTrace(app, run.id);
    const [after] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, run.id));
    const reviews = await pg.handle.db.select().from(t.reviews).where(eq(t.reviews.prId, pull.id));
    const [pullAfter] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, pull.id));
    await app.close();
    return { run: after, trace, reviews, lastReviewedSha: pullAfter?.lastReviewedSha ?? null };
  }

  it('a run reaped by another API process stays failed with the reaper reason and is not called a user cancel', async () => {
    const { run, trace, reviews, lastReviewedSha } = await reviewInterruptedBy(async () => {
      expect(await reapStaleRunningRuns(pg.handle.db)).toBeGreaterThanOrEqual(1);
    });

    expect(run?.status).toBe('failed');
    expect(run?.error).toBe(RESTARTED_RUN_ERROR);
    expect(reviews).toEqual([]);
    expect(lastReviewedSha).toBeNull();
    const log = JSON.stringify(trace.log);
    expect(log).not.toMatch(/cancelled by user/i);
    expect(log).toContain('Result discarded: this run was already marked failed');
  });

  it('a run the user cancels while the model is answering is still cancelled and keeps no review', async () => {
    const { run, trace, reviews, lastReviewedSha } = await reviewInterruptedBy(async (app, prId) => {
      const runId = await runningRunOf(prId);
      const res = await app.inject({ method: 'POST', url: `/runs/${runId}/cancel` });
      expect(res.statusCode).toBeLessThan(300);
    });

    expect(run?.status).toBe('cancelled');
    expect(run?.error).toBe('Cancelled by user');
    expect(reviews).toEqual([]);
    expect(lastReviewedSha).toBeNull();
    expect(JSON.stringify(trace.log)).toMatch(/Run cancelled by user/);
  });
});
