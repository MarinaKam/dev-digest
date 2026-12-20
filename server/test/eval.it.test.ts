import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, inArray } from 'drizzle-orm';
import type {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseList,
  EvalCaseTrial,
  EvalDashboard,
  EvalRunConfig,
  EvalRunDetail,
  EvalRunSummary,
  EvalTrialResult,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { loadEvalCases } from '../src/db/load-eval-cases.js';
import { MockEmbedder, MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import { EvalService } from '../src/modules/eval/service.js';
import * as t from '../src/db/schema.js';
import { EvalRepository, type StartRunInput } from '../src/modules/eval/repository.js';
import type { EvalRunFinish } from '../src/modules/eval/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const CONFIG: EvalRunConfig = {
  system_prompt: 'review it',
  strategy: 'single-pass',
  skills: [
    { name: 'first-skill', version: 2, description: 'd1', body: 'b1' },
    { name: 'second-skill', version: 1, description: 'd2', body: 'b2' },
  ],
};

const caseInput = (name: string, over: Partial<EvalCaseInput> = {}): EvalCaseInput => ({
  name,
  input_diff: 'diff --git a/a.ts b/a.ts\n@@ -1 +1 @@\n-a\n+b\n',
  input_meta: { title: 'title', body: 'body', head_sha: null },
  expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null },
  source_finding_id: null,
  notes: null,
  ...over,
});

const trial = (caseId: string, n: number, over: Partial<EvalTrialResult> = {}): EvalTrialResult => ({
  case_id: caseId,
  trial: n,
  status: 'answered',
  error: null,
  pass: true,
  kept: [],
  dropped: [],
  duration_ms: 5,
  tokens_in: 10,
  tokens_out: 4,
  cost_usd: 0.5,
  ...over,
});

const finish = (over: Partial<EvalRunFinish> = {}): EvalRunFinish => ({
  status: 'done',
  error: null,
  durationMs: 9,
  recall: 1,
  precision: 1,
  groundingPassRate: 1,
  findingsKept: 1,
  invalidCitations: 0,
  casesPassed: 1,
  tokensIn: 10,
  tokensOut: 4,
  costUsd: 0.5,
  costComplete: true,
  ...over,
});

d('eval repository', () => {
  let pg: PgFixture;
  let repo: EvalRepository;
  let ws: string;
  let otherWs: string;
  let counter = 0;

  beforeAll(async () => {
    pg = await startPg();
    repo = new EvalRepository(pg.handle.db);
    const [a] = await pg.handle.db.insert(t.workspaces).values({ name: 'eval-ws-a' }).returning();
    const [b] = await pg.handle.db.insert(t.workspaces).values({ name: 'eval-ws-b' }).returning();
    if (!a || !b) throw new Error('no workspace');
    ws = a.id;
    otherWs = b.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newAgent(workspaceId = ws): Promise<string> {
    counter += 1;
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name: `eval-repo-agent-${counter}`, provider: 'openai', model: 'm', systemPrompt: 'p' })
      .returning();
    if (!row) throw new Error('no agent');
    return row.id;
  }

  const startInput = (agentId: string, over: Partial<StartRunInput> = {}): StartRunInput => ({
    workspaceId: ws,
    agentId,
    agentName: 'Agent Name',
    agentVersion: 3,
    provider: 'openai',
    model: 'model-x',
    trials: 2,
    config: CONFIG,
    ...over,
  });

  async function addCase(agentId: string, name: string) {
    const r = await repo.createCase(ws, agentId, caseInput(name));
    if (r.kind !== 'ok') throw new Error(`case not created: ${r.kind}`);
    return r.case;
  }

  describe('cases and the dataset version (AC-11, AC-12, AC-17, AC-18, AC-19)', () => {
    it('reads version 0 for an agent without cases, then +1 per added case', async () => {
      const agent = await newAgent();
      expect(await repo.listCases(ws, agent)).toEqual({ datasetVersion: 0, cases: [] });
      await addCase(agent, 'one');
      await addCase(agent, 'two');
      const list = await repo.listCases(ws, agent);
      expect(list.datasetVersion).toBe(2);
      expect(list.cases.map((c) => [c.name, c.contentVersion])).toEqual([
        ['one', 1],
        ['two', 2],
      ]);
    });

    it('refuses a repeated name with name_taken and leaves the version', async () => {
      const agent = await newAgent();
      await addCase(agent, 'dup');
      expect(await repo.createCase(ws, agent, caseInput('dup'))).toEqual({ kind: 'name_taken' });
      expect((await repo.listCases(ws, agent)).datasetVersion).toBe(1);
    });

    it('refuses a rename onto another case name', async () => {
      const agent = await newAgent();
      await addCase(agent, 'first');
      const second = await addCase(agent, 'second');
      expect(await repo.updateCase(ws, agent, second.id, caseInput('first'))).toEqual({ kind: 'name_taken' });
      expect((await repo.getCase(ws, second.id))?.name).toBe('second');
    });

    it('raises the version for each content field, and the saved values read back', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'content');
      const base = caseInput('content');
      const changes: EvalCaseInput[] = [
        { ...base, input_diff: `${base.input_diff}+c\n` },
        { ...base, input_meta: { ...base.input_meta, title: 'other' } },
        { ...base, input_meta: { ...base.input_meta, body: 'other' } },
        { ...base, expectation: { ...base.expectation, type: 'must_not_flag' } },
        { ...base, expectation: { ...base.expectation, file: 'b.ts' } },
        { ...base, expectation: { ...base.expectation, start_line: 2, end_line: 3 } },
      ];
      let version = 1;
      for (const change of changes) {
        const r = await repo.updateCase(ws, agent, c.id, change);
        version += 1;
        expect(r).toMatchObject({ kind: 'ok', datasetVersion: version });
        expect(r.kind === 'ok' && r.case.contentVersion).toBe(version);
        await repo.updateCase(ws, agent, c.id, base);
        version += 1;
      }
      const read = await repo.getCase(ws, c.id);
      expect(read?.inputDiff).toBe(base.input_diff);
      expect((await repo.listCases(ws, agent)).datasetVersion).toBe(version);
    });

    it('keeps the version when only labels change or nothing changes', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'labels');
      const base = caseInput('labels');
      const labelOnly: EvalCaseInput[] = [
        { ...base, name: 'renamed' },
        { ...base, name: 'renamed', notes: 'a note' },
        { ...base, name: 'renamed', notes: 'a note', expectation: { ...base.expectation, severity: 'warning', category: 'bug', title: 'T' } },
        { ...base, name: 'renamed', notes: 'a note', expectation: { ...base.expectation, severity: 'warning', category: 'bug', title: 'T' } },
      ];
      for (const input of labelOnly) {
        const r = await repo.updateCase(ws, agent, c.id, input);
        expect(r).toMatchObject({ kind: 'ok', datasetVersion: 1 });
        expect(r.kind === 'ok' && r.case.contentVersion).toBe(1);
      }
      const read = await repo.getCase(ws, c.id);
      expect(read).toMatchObject({ name: 'renamed', notes: 'a note' });
      expect(read?.expectation).toMatchObject({ severity: 'warning', category: 'bug', title: 'T' });
    });

    it('raises the version on delete and never reuses a number', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'gone');
      expect(await repo.deleteCase(ws, agent, c.id)).toEqual({ kind: 'ok', datasetVersion: 2 });
      expect(await repo.deleteCase(ws, agent, c.id)).toEqual({ kind: 'not_found' });
      const again = await repo.createCase(ws, agent, caseInput('gone'));
      expect(again).toMatchObject({ kind: 'ok', datasetVersion: 3 });
    });

    it('scopes every read and write by workspace', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'mine');
      expect(await repo.getCase(otherWs, c.id)).toBeNull();
      expect((await repo.listCases(otherWs, agent)).cases).toEqual([]);
      expect(await repo.createCase(otherWs, agent, caseInput('x'))).toEqual({ kind: 'not_found' });
      expect(await repo.updateCase(otherWs, agent, c.id, caseInput('mine'))).toEqual({ kind: 'not_found' });
      expect(await repo.deleteCase(otherWs, agent, c.id)).toEqual({ kind: 'not_found' });
      expect(await repo.startRun(startInput(agent, { workspaceId: otherWs }))).toEqual({ kind: 'not_found' });
      expect(await repo.createCase(ws, '00000000-0000-4000-8000-000000000000', caseInput('x'))).toEqual({ kind: 'not_found' });
      expect((await repo.listCases(ws, agent)).datasetVersion).toBe(1);
    });

    it('refuses an agent of another workspace without a dataset row and writes no row', async () => {
      const foreign = await newAgent(otherWs);
      expect(await repo.createCase(ws, foreign, caseInput('x'))).toEqual({ kind: 'not_found' });
      expect(await repo.createMany(ws, foreign, [caseInput('x')])).toEqual({ kind: 'not_found' });
      expect(await repo.startRun(startInput(foreign))).toEqual({ kind: 'not_found' });
      const rows = await pg.handle.db.select().from(t.evalDatasets).where(eq(t.evalDatasets.agentId, foreign));
      expect(rows).toEqual([]);
    });

    it('createMany adds each case with +1, skips existing names, and stores nothing on error', async () => {
      const agent = await newAgent();
      await addCase(agent, 'exists');
      const r = await repo.createMany(ws, agent, [caseInput('exists'), caseInput('n1'), caseInput('n2'), caseInput('n1')]);
      expect(r).toMatchObject({ kind: 'ok', skipped: ['exists', 'n1'], datasetVersion: 3 });
      expect(r.kind === 'ok' && r.added.map((c) => [c.name, c.contentVersion])).toEqual([
        ['n1', 2],
        ['n2', 3],
      ]);
      const none = await repo.createMany(ws, agent, [caseInput('exists')]);
      expect(none).toMatchObject({ kind: 'ok', added: [], datasetVersion: 3 });

      // An invalid value (a missing diff) fails the insert; the whole load rolls back.
      const bad = { ...caseInput('bad'), input_diff: undefined } as unknown as EvalCaseInput;
      await expect(repo.createMany(ws, agent, [caseInput('good'), bad])).rejects.toThrow();
      const list = await repo.listCases(ws, agent);
      expect(list.datasetVersion).toBe(3);
      expect(list.cases.map((c) => c.name)).not.toContain('good');
    });
  });

  describe('starting a run (AC-21, AC-25, AC-26)', () => {
    it('refuses an agent without cases', async () => {
      const agent = await newAgent();
      expect(await repo.startRun(startInput(agent))).toEqual({ kind: 'no_cases' });
    });

    it('stores the run and every snapshot field, readable by workspace only', async () => {
      const agent = await newAgent();
      const c1 = await addCase(agent, 'snap-1');
      const c2 = await addCase(agent, 'snap-2');
      const started = await repo.startRun(startInput(agent));
      if (started.kind !== 'ok') throw new Error(started.kind);
      expect(started.run).toMatchObject({
        status: 'running',
        agentName: 'Agent Name',
        agentVersion: 3,
        provider: 'openai',
        model: 'model-x',
        datasetVersion: 2,
        trials: 2,
        trialsTotal: 4,
        casesTotal: 2,
        trialsFinished: 0,
        costUsd: null,
        costComplete: true,
      });
      const detail = await repo.getRun(ws, started.run.id);
      expect(detail?.config).toEqual(CONFIG);
      expect(detail?.cases.map((c) => c.id)).toEqual([c1.id, c2.id]);
      expect(detail?.cases[0]).toEqual({
        id: c1.id,
        name: 'snap-1',
        input_diff: c1.inputDiff,
        input_meta: c1.inputMeta,
        expectation: c1.expectation,
      });
      expect(await repo.getRun(otherWs, started.run.id)).toBeNull();
      expect(await repo.runSnapshot(started.run.id)).toMatchObject({ trials: 2, datasetVersion: 2, provider: 'openai', model: 'model-x' });
    });

    it('two starts at once give one run and one in_progress', async () => {
      const agent = await newAgent();
      await addCase(agent, 'race');
      const results = await Promise.all([repo.startRun(startInput(agent)), repo.startRun(startInput(agent))]);
      expect(results.map((r) => r.kind).sort()).toEqual(['in_progress', 'ok']);
      const runs = await repo.listRuns(ws, agent, 10);
      expect(runs).toHaveLength(1);
    });

    it('a case write and a run start at once do not deadlock, and the run sees a whole set', async () => {
      const agent = await newAgent();
      await addCase(agent, 'base');
      const rounds = await Promise.all([
        repo.startRun(startInput(agent)),
        repo.createCase(ws, agent, caseInput('during')),
        repo.createCase(ws, agent, caseInput('during-2')),
      ]);
      const run = rounds[0];
      if (run.kind !== 'ok') throw new Error(run.kind);
      const snap = await repo.runSnapshot(run.run.id);
      expect(snap?.cases.length).toBe(run.run.casesTotal);
      expect(snap?.datasetVersion).toBe(snap?.cases.length);
    });

    it('allows a new run after the first one ended', async () => {
      const agent = await newAgent();
      await addCase(agent, 'again');
      const first = await repo.startRun(startInput(agent));
      if (first.kind !== 'ok') throw new Error(first.kind);
      await repo.finishRun(first.run.id, finish());
      expect((await repo.startRun(startInput(agent))).kind).toBe('ok');
    });
  });

  describe('results, finishing and outcomes (AC-13, AC-14, AC-16)', () => {
    it('saves results only while running, and finishRun acts only over running', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'store');
      const started = await repo.startRun(startInput(agent, { trials: 1 }));
      if (started.kind !== 'ok') throw new Error(started.kind);
      const id = started.run.id;
      expect(await repo.runIsActive(id)).toBe(true);
      expect(await repo.saveResult(id, trial(c.id, 1))).toBe(true);
      expect((await repo.listRuns(ws, agent, 5))[0]?.trialsFinished).toBe(1);

      await repo.finishRun(id, finish());
      expect(await repo.runIsActive(id)).toBe(false);
      expect(await repo.saveResult(id, trial(c.id, 2))).toBe(false);
      await repo.finishRun(id, finish({ status: 'failed', error: 'late' }));
      expect((await repo.getRun(ws, id))?.run).toMatchObject({ status: 'done', error: null, recall: 1 });
      expect(await repo.results(id)).toHaveLength(1);
      expect(await repo.saveResult('00000000-0000-4000-8000-000000000000', trial(c.id, 1))).toBe(false);
    });

    it('keeps a deleted case in the past run (AC-16)', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'removed-later');
      const started = await repo.startRun(startInput(agent, { trials: 1 }));
      if (started.kind !== 'ok') throw new Error(started.kind);
      await repo.saveResult(started.run.id, trial(c.id, 1));
      await repo.finishRun(started.run.id, finish());
      await repo.deleteCase(ws, agent, c.id);
      const detail = await repo.getRun(ws, started.run.id);
      expect(detail?.cases.map((x) => x.name)).toEqual(['removed-later']);
      expect(detail?.cases[0]?.input_diff).toBe(c.inputDiff);
      expect(detail?.results.map((r) => r.case_id)).toEqual([c.id]);
    });

    it('gives the latest done or partial run as the outcome source, with its dataset version', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'scored');
      expect(await repo.latestScoredRun(ws, agent)).toBeNull();
      const first = await repo.startRun(startInput(agent, { trials: 1 }));
      if (first.kind !== 'ok') throw new Error(first.kind);
      await repo.saveResult(first.run.id, trial(c.id, 1));
      await repo.finishRun(first.run.id, finish({ status: 'partial' }));
      const second = await repo.startRun(startInput(agent, { trials: 1 }));
      if (second.kind !== 'ok') throw new Error(second.kind);
      await repo.finishRun(second.run.id, finish({ status: 'failed', error: 'x' }));

      const scored = await repo.latestScoredRun(ws, agent);
      expect(scored?.run).toEqual({ id: first.run.id, datasetVersion: 1, startedAt: expect.any(Date) });
      expect(scored?.results.map((r) => r.case_id)).toEqual([c.id]);
      expect(await repo.latestScoredRun(otherWs, agent)).toBeNull();

      // A later content change makes the case content version exceed the run's version (AC-14).
      await repo.updateCase(ws, agent, c.id, { ...caseInput('scored'), input_meta: { title: 'new', body: 'body', head_sha: null } });
      const after = await repo.getCase(ws, c.id);
      expect(after?.contentVersion).toBeGreaterThan(scored?.run.datasetVersion ?? 99);
    });

    it('lists the latest run per agent and the newest runs of the workspace, without snapshots', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'listing');
      const r1 = await repo.startRun(startInput(agent, { trials: 1 }));
      if (r1.kind !== 'ok') throw new Error(r1.kind);
      await repo.finishRun(r1.run.id, finish());
      const r2 = await repo.startRun(startInput(agent, { trials: 1 }));
      if (r2.kind !== 'ok') throw new Error(r2.kind);
      await repo.saveResult(r2.run.id, trial(c.id, 1));

      const latest = await repo.latestRunPerAgent(ws);
      const mine = latest.filter((r) => r.agentId === agent);
      expect(mine.map((r) => r.id)).toEqual([r2.run.id]);
      expect(mine[0]?.trialsFinished).toBe(1);
      expect(Object.keys(mine[0] ?? {})).not.toContain('config');
      expect((await repo.recentRuns(ws, 1))).toHaveLength(1);
      expect((await repo.recentRuns(otherWs, 20))).toEqual([]);
      expect((await repo.listRuns(ws, agent, 1)).map((r) => r.id)).toEqual([r2.run.id]);
    });
  });

  describe('reaping runs after a restart (AC-31)', () => {
    it('fails a running run, keeps results, sums tokens and the known cost, drops metrics', async () => {
      const agent = await newAgent();
      const c = await addCase(agent, 'reaped');
      const started = await repo.startRun(startInput(agent, { trials: 3 }));
      if (started.kind !== 'ok') throw new Error(started.kind);
      const id = started.run.id;
      await repo.saveResult(id, trial(c.id, 1, { cost_usd: 0.25 }));
      await repo.saveResult(id, trial(c.id, 2, { cost_usd: 0 }));
      await repo.saveResult(id, trial(c.id, 3, { cost_usd: null, status: 'error', pass: null, error: 'boom' }));

      const reaped = await repo.reapRunningRuns('interrupted by a server restart');
      const mine = reaped.find((r) => r.run.id === id);
      expect(mine).toMatchObject({
        answered: 2,
        failed: 1,
        run: { id, agentId: agent, status: 'failed', trialsFinished: 3, trialsTotal: 3, casesPassed: 0, tokensIn: 30, tokensOut: 12, costUsd: 0.25, costComplete: false },
      });

      const detail = await repo.getRun(ws, id);
      expect(detail?.run).toMatchObject({
        status: 'failed',
        error: 'interrupted by a server restart',
        recall: null,
        precision: null,
        groundingPassRate: null,
        findingsKept: 0,
        casesPassed: 0,
        tokensIn: 30,
        tokensOut: 12,
        costUsd: 0.25,
        costComplete: false,
        trialsFinished: 3,
      });
      expect(detail?.run.durationMs).not.toBeNull();
      expect(detail?.results).toHaveLength(3);
      expect(await repo.saveResult(id, trial(c.id, 4))).toBe(false);
      expect(await repo.reapRunningRuns('again')).toEqual([]);
    });

    it('clamps the duration of a run left running for 60 days', async () => {
      const agent = await newAgent();
      await addCase(agent, 'old-run');
      const started = await repo.startRun(startInput(agent));
      if (started.kind !== 'ok') throw new Error(started.kind);
      await pg.handle.db
        .update(t.evalRuns)
        .set({ startedAt: new Date(Date.now() - 60 * 24 * 3600 * 1000) })
        .where(eq(t.evalRuns.id, started.run.id));
      await repo.reapRunningRuns('interrupted by a server restart');
      expect((await repo.getRun(ws, started.run.id))?.run).toMatchObject({ status: 'failed', durationMs: 2147483647 });
    });

    it('keeps a null cost when no trial has a known cost, and a 0 cost as 0', async () => {
      const a = await newAgent();
      const ca = await addCase(a, 'no-cost');
      const ra = await repo.startRun(startInput(a, { trials: 1 }));
      if (ra.kind !== 'ok') throw new Error(ra.kind);
      await repo.saveResult(ra.run.id, trial(ca.id, 1, { cost_usd: null }));

      const b = await newAgent();
      const cb = await addCase(b, 'free');
      const rb = await repo.startRun(startInput(b, { trials: 1 }));
      if (rb.kind !== 'ok') throw new Error(rb.kind);
      await repo.saveResult(rb.run.id, trial(cb.id, 1, { cost_usd: 0 }));

      await repo.reapRunningRuns('interrupted by a server restart');
      expect((await repo.getRun(ws, ra.run.id))?.run.costUsd).toBeNull();
      expect((await repo.getRun(ws, rb.run.id))?.run.costUsd).toBe(0);
      const row = await pg.handle.db.select().from(t.evalRuns).where(eq(t.evalRuns.id, ra.run.id));
      expect(row[0]?.status).toBe('failed');
    });
  });
});


// ============================================================ routes (T14)

const A_DIFF = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,1 +1,2 @@\n const a = 1;\n+const b = 2;\n';
/** The pull request's current diff: `a.ts` sits next to `a.tsx` (AC-5). */
const PR_DIFF =
  A_DIFF +
  'diff --git a/src/a.tsx b/src/a.tsx\n--- a/src/a.tsx\n+++ b/src/a.tsx\n@@ -1,1 +1,2 @@\n const x = 1;\n+const y = 2;\n';
const REVIEW = { verdict: 'comment', summary: 's', score: 80, findings: [] };

/** Answers a fixed review; every call waits for the gate while it is held. */
class GatedLLM extends MockLLMProvider {
  private gate: Promise<void> = Promise.resolve();
  private open: () => void = () => {};
  /** When set, the model answers this instead of REVIEW. */
  dirty: unknown = null;
  /** When set, every call fails with it (after the request is recorded). */
  failWith: Error | null = null;
  constructor() {
    super('openai', { structured: REVIEW });
  }
  hold() {
    this.gate = new Promise((resolve) => {
      this.open = resolve;
    });
  }
  release() {
    this.open();
  }
  get requests(): StructuredRequest<unknown>[] {
    return this.calls.filter((c) => c.method === 'completeStructured').map((c) => c.req as StructuredRequest<unknown>);
  }
  override async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    // Record and compute first, so a test sees the request before it opens the gate.
    let result: Promise<StructuredResult<T>>;
    if (this.failWith) {
      this.calls.push({ method: 'completeStructured', req });
      await this.gate;
      throw this.failWith;
    }
    if (this.dirty === null) result = super.completeStructured(req);
    else {
      this.calls.push({ method: 'completeStructured', req });
      result = new MockLLMProvider('openai', { structured: this.dirty }).completeStructured(req);
    }
    await this.gate;
    return result;
  }
}

/** A git that can fail, so a diff has to come from the stored files (or nothing). */
class SwitchGit extends MockGitClient {
  offline = false;
  override async diff(...args: Parameters<MockGitClient['diff']>) {
    if (this.offline) throw new Error('offline');
    return super.diff(...args);
  }
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check: () => boolean | Promise<boolean>) {
  for (let i = 0; i < 500 && !(await check()); i++) await wait(10);
  if (!(await check())) throw new Error('condition not reached');
}

d('eval routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: Awaited<ReturnType<typeof buildApp>>;
  let ws: string;
  let otherWs: string;
  let llm: GatedLLM;
  let git: SwitchGit;
  let repo: EvalRepository;
  let n = 0;

  const overrides = () => ({
    embedder: new MockEmbedder(),
    git,
    llm: { openai: llm, openrouter: llm, anthropic: llm },
  });
  const configOf = (extra: Record<string, unknown> = {}) => ({
    ...loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
    logLevel: 'silent' as const,
    ...extra,
  });

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [a] = await pg.handle.db.select().from(t.workspaces);
    const [b] = await pg.handle.db.insert(t.workspaces).values({ name: 'eval-routes-other' }).returning();
    if (!a || !b) throw new Error('no workspace');
    ws = a.id;
    otherWs = b.id;
    llm = new GatedLLM();
    git = new SwitchGit({ diff: PR_DIFF });
    repo = new EvalRepository(pg.handle.db);
    app = await buildApp({ config: configOf(), db: pg.handle.db, overrides: overrides() });
  });
  afterAll(async () => {
    llm?.release();
    await app?.close();
    await pg?.stop();
  });

  // ---- helpers

  const call = (method: 'GET' | 'POST' | 'PUT' | 'DELETE', url: string, payload?: unknown) =>
    app.inject({ method, url, ...(payload === undefined ? {} : { payload: payload as object }) });
  const body = <T>(res: { json: () => unknown }) => res.json() as T;
  const payloadOf = (name: string, over: Partial<EvalCaseInput> = {}): EvalCaseInput => ({
    name,
    input_diff: A_DIFF,
    input_meta: { title: 'Add b', body: 'Adds b.', head_sha: null },
    expectation: { type: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 },
    ...over,
  });

  async function newAgent(extra: Record<string, unknown> = {}): Promise<string> {
    const res = await call('POST', '/agents', {
      name: `Eval Routes Agent ${++n}`,
      provider: 'openai',
      model: 'gpt-4.1',
      system_prompt: 'Original prompt.',
      repo_intel: false,
      ...extra,
    });
    expect(res.statusCode).toBe(201);
    return body<{ id: string }>(res).id;
  }
  async function newSkill(name: string, text: string, extra: Record<string, unknown> = {}): Promise<string> {
    const res = await call('POST', '/skills', { name, description: `Apply ${name}.`, type: 'rubric', body: text, ...extra });
    expect(res.statusCode).toBe(200);
    return body<{ id: string }>(res).id;
  }
  async function addCase(agentId: string, name: string, over: Partial<EvalCaseInput> = {}): Promise<EvalCase> {
    const res = await call('POST', `/agents/${agentId}/eval-cases`, payloadOf(name, over));
    expect(res.statusCode).toBe(201);
    return body<EvalCase>(res);
  }
  const listOf = async (agentId: string) => body<EvalCaseList>(await call('GET', `/agents/${agentId}/eval-cases`));
  const startRun = (agentId: string, payload: unknown = {}) => call('POST', `/agents/${agentId}/eval-runs`, payload);
  const detailOf = async (runId: string) => {
    const res = await call('GET', `/eval/runs/${runId}`);
    expect(res.statusCode).toBe(200);
    return body<EvalRunDetail>(res);
  };
  const settle = async (runId: string) => {
    await waitFor(async () => (await detailOf(runId)).status !== 'running');
    return detailOf(runId);
  };
  /** Hold the model for the body, and always open the gate again. */
  async function gated(run: () => Promise<void>) {
    llm.hold();
    try {
      await run();
    } finally {
      llm.release();
    }
  }
  async function newPull(workspaceId = ws) {
    const k = ++n;
    const [r] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name: `er-${k}`, fullName: `acme/er-${k}` })
      .returning();
    if (!r) throw new Error('no repo');
    const [pull] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: r.id,
        number: k,
        title: 'Pull title',
        author: 'dev',
        branch: 'feat/x',
        base: 'main',
        headSha: `abcdef${k}`,
        body: 'Pull body.',
      })
      .returning();
    if (!pull) throw new Error('no pull');
    return pull.id;
  }
  /** A review (of `agentId`, or none) holding one finding on `src/a.ts`. */
  async function newFinding(
    opts: { agentId?: string | null; workspaceId?: string; decided?: 'accepted' | 'dismissed' | null; line?: number } = {},
  ) {
    const workspaceId = opts.workspaceId ?? ws;
    const prId = await newPull(workspaceId);
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId: opts.agentId ?? null, kind: 'review', verdict: 'comment', summary: 's', score: 50 })
      .returning();
    if (!review) throw new Error('no review');
    const decided = opts.decided === undefined ? 'accepted' : opts.decided;
    const line = opts.line ?? 2;
    const [finding] = await pg.handle.db
      .insert(t.findings)
      .values({
        reviewId: review.id,
        file: 'src/a.ts',
        startLine: line,
        endLine: line,
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded key',
        rationale: 'because',
        confidence: 0.9,
        acceptedAt: decided === 'accepted' ? new Date() : null,
        dismissedAt: decided === 'dismissed' ? new Date() : null,
      })
      .returning();
    if (!finding) throw new Error('no finding');
    return { findingId: finding.id, reviewId: review.id, prId };
  }
  const draftOf = (findingId: string) => call('GET', `/findings/${findingId}/eval-case-draft`);
  const code = (res: { json: () => unknown }) => (res.json() as { error: { code: string } }).error.code;

  // ---- draft (AC-3, AC-5, AC-6, AC-7)

  describe('draft from a finding', () => {
    it('freezes only the file of the finding, with the title, body and head commit, and stores nothing (AC-3, AC-5)', async () => {
      const agent = await newAgent();
      const { findingId, prId } = await newFinding({ agentId: agent });
      const before = await listOf(agent);
      const res = await draftOf(findingId);
      expect(res.statusCode, res.body).toBe(200);
      const draft = body<EvalCaseDraft>(res);
      expect(draft.agent_id).toBe(agent);
      expect(draft.case.input_diff).toContain('diff --git a/src/a.ts b/src/a.ts');
      expect(draft.case.input_diff).not.toContain('a.tsx');
      expect(draft.case.input_meta).toMatchObject({ title: 'Pull title', body: 'Pull body.' });
      const [pull] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, prId));
      expect(draft.case.input_meta.head_sha).toBe(pull?.headSha);
      expect(draft.case.expectation).toMatchObject({ type: 'must_find', file: 'src/a.ts', start_line: 2, end_line: 2 });
      expect(draft.case.source_finding_id).toBe(findingId);
      expect(await listOf(agent)).toEqual(before);
      expect(before).toEqual({ dataset_version: 0, cases: [] });
    });

    it('drafts a dismissed finding as must_not_flag, and an undecided one is 409 finding_not_decided', async () => {
      const agent = await newAgent();
      const dismissed = await newFinding({ agentId: agent, decided: 'dismissed' });
      expect(body<EvalCaseDraft>(await draftOf(dismissed.findingId)).case.expectation.type).toBe('must_not_flag');
      const undecided = await newFinding({ agentId: agent, decided: null });
      const res = await draftOf(undecided.findingId);
      expect([res.statusCode, code(res)]).toEqual([409, 'finding_not_decided']);
    });

    it('a review without an agent, or with a deleted agent, is 409 finding_without_agent (AC-7)', async () => {
      const none = await draftOf((await newFinding({ agentId: null })).findingId);
      expect([none.statusCode, code(none)]).toEqual([409, 'finding_without_agent']);
      const agent = await newAgent();
      const { findingId } = await newFinding({ agentId: agent });
      expect((await call('DELETE', `/agents/${agent}`)).statusCode).toBe(200);
      const gone = await draftOf(findingId);
      expect([gone.statusCode, code(gone)]).toEqual([409, 'finding_without_agent']);
    });

    it('lines outside the current diff, or no diff at all, are 409 finding_not_in_diff and store nothing (AC-6)', async () => {
      const agent = await newAgent();
      const outside = await draftOf((await newFinding({ agentId: agent, line: 50 })).findingId);
      expect([outside.statusCode, code(outside)]).toEqual([409, 'finding_not_in_diff']);
      const { findingId } = await newFinding({ agentId: agent });
      git.offline = true;
      try {
        const offline = await draftOf(findingId);
        expect([offline.statusCode, code(offline)]).toEqual([409, 'finding_not_in_diff']);
      } finally {
        git.offline = false;
      }
      expect((await listOf(agent)).cases).toEqual([]);
    });
  });

  // ---- cases (AC-8, AC-10, AC-11, AC-12, AC-16, AC-17)

  describe('cases', () => {
    it('creates with 201, lists it and moves the dataset version 0 -> +1 per change (AC-8, AC-12, AC-17)', async () => {
      const agent = await newAgent();
      expect((await listOf(agent)).dataset_version).toBe(0);
      const created = await addCase(agent, 'first');
      expect(created).toMatchObject({ owner_kind: 'agent', owner_id: agent, name: 'first', last_outcome: null });
      expect(await listOf(agent)).toMatchObject({ dataset_version: 1, cases: [{ id: created.id, name: 'first' }] });

      const edited = await call('PUT', `/eval/cases/${created.id}`, payloadOf('first', { input_meta: { title: 'New title', body: 'New body.' }, notes: 'n' }));
      expect(edited.statusCode).toBe(200);
      const list = await listOf(agent);
      expect(list.dataset_version).toBe(2);
      expect(list.cases[0]).toMatchObject({ input_meta: { title: 'New title', body: 'New body.' }, notes: 'n' });
      expect(await listOf(agent)).toEqual(list);

      const second = await addCase(agent, 'second');
      expect((await listOf(agent)).dataset_version).toBe(3);
      expect((await call('DELETE', `/eval/cases/${second.id}`)).statusCode).toBe(200);
      expect((await listOf(agent)).dataset_version).toBe(4);
    });

    it('refuses a repeated name with 409 eval_case_name_taken, on create, on rename, and for the same finding twice (AC-11)', async () => {
      const agent = await newAgent();
      const { findingId } = await newFinding({ agentId: agent });
      const draft = body<EvalCaseDraft>(await draftOf(findingId)).case;
      expect((await call('POST', `/agents/${agent}/eval-cases`, draft)).statusCode).toBe(201);
      const again = await call('POST', `/agents/${agent}/eval-cases`, draft);
      expect([again.statusCode, code(again)]).toEqual([409, 'eval_case_name_taken']);
      const other = await addCase(agent, 'other');
      const rename = await call('PUT', `/eval/cases/${other.id}`, payloadOf(draft.name));
      expect([rename.statusCode, code(rename)]).toEqual([409, 'eval_case_name_taken']);
      expect((await listOf(agent)).cases).toHaveLength(2);
    });

    it('refuses an unparsable diff, a missing file and lines outside the hunks with 422 and the field, storing nothing (AC-10)', async () => {
      const agent = await newAgent();
      const expectation = (over: object) => ({ ...payloadOf('x').expectation, ...over });
      const bad: [string, Partial<EvalCaseInput>][] = [
        ['input_diff', { input_diff: 'this is not a diff' }],
        ['file', { expectation: expectation({ file: 'src/missing.ts' }) }],
        ['start_line', { expectation: expectation({ start_line: 40, end_line: 41 }) }],
        ['end_line', { expectation: expectation({ start_line: 2, end_line: 1 }) }],
      ];
      for (const [field, over] of bad) {
        const res = await call('POST', `/agents/${agent}/eval-cases`, payloadOf(`bad-${field}`, over));
        expect([res.statusCode, code(res)]).toEqual([422, 'eval_case_invalid']);
        expect((res.json() as { error: { details: { field: string } } }).error.details.field).toBe(field);
      }
      const ok = await addCase(agent, 'ok');
      const put = await call('PUT', `/eval/cases/${ok.id}`, payloadOf('ok', { input_diff: 'nope' }));
      expect([put.statusCode, code(put)]).toEqual([422, 'eval_case_invalid']);
      const list = await listOf(agent);
      expect(list.dataset_version).toBe(1);
      expect(list.cases.map((c) => c.input_diff)).toEqual([A_DIFF]);
    });

    it('refuses a hunk whose declared range has no body with 422 on input_diff, storing nothing (AC-10)', async () => {
      const agent = await newAgent();
      const kept = await addCase(agent, 'kept');
      const hollow = 'diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -0,0 +1,9999999999 @@';
      const post = await call('POST', `/agents/${agent}/eval-cases`, payloadOf('hollow', { input_diff: hollow }));
      expect([post.statusCode, code(post)]).toEqual([422, 'eval_case_invalid']);
      expect((post.json() as { error: { details: { field: string } } }).error.details.field).toBe('input_diff');
      const put = await call('PUT', `/eval/cases/${kept.id}`, payloadOf('kept', { input_diff: hollow }));
      expect([put.statusCode, code(put)]).toEqual([422, 'eval_case_invalid']);
      expect((put.json() as { error: { details: { field: string } } }).error.details.field).toBe('input_diff');
      const list = await listOf(agent);
      expect(list.dataset_version).toBe(1);
      expect(list.cases.map((c) => [c.name, c.input_diff])).toEqual([['kept', A_DIFF]]);
    });

    it('accepts a diff of 200,000 characters and answers 422 (not 413) for a slightly larger one (NFR-4)', async () => {
      const agent = await newAgent();
      const sized = (size: number) => {
        const pad = 'x'.repeat(size - A_DIFF.length);
        return A_DIFF.replace('+const b = 2;\n', `+const b = 2; // ${pad}\n`).slice(0, size).padEnd(size, ' ');
      };
      const exact = await call('POST', `/agents/${agent}/eval-cases`, payloadOf('exact', { input_diff: sized(200_000) }));
      expect(exact.statusCode).toBe(201);
      const over = await call('POST', `/agents/${agent}/eval-cases`, payloadOf('over', { input_diff: sized(200_001) }));
      expect([over.statusCode, code(over)]).toEqual([422, 'validation_error']);
      const put = await call('PUT', `/eval/cases/${body<EvalCase>(exact).id}`, payloadOf('exact', { input_diff: sized(200_001) }));
      expect(put.statusCode).toBe(422);
      expect(
        (await call('POST', `/agents/${agent}/eval-cases`, payloadOf('long-name', { name: 'n'.repeat(81) }))).statusCode,
      ).toBe(422);
    });

    it('answers 422 for NUL or a lone surrogate in any text of a case, storing nothing', async () => {
      const agent = await newAgent();
      const NUL = String.fromCharCode(0);
      const LONE = String.fromCharCode(0xd800);
      for (const bad of [NUL, LONE]) {
        const res = await call('POST', `/agents/${agent}/eval-cases`, payloadOf(`nul-${bad.charCodeAt(0)}`, {
          input_meta: { title: `T${bad}`, body: 'B', head_sha: null },
        }));
        expect([res.statusCode, code(res)]).toEqual([422, 'eval_case_invalid']);
        const diff = await call('POST', `/agents/${agent}/eval-cases`, payloadOf('nul-diff', { input_diff: A_DIFF + bad }));
        expect(diff.statusCode).toBe(422);
        expect((await call('POST', `/agents/${agent}/eval-cases`, payloadOf(`n${bad}`))).statusCode).toBe(422);
      }
      expect((await listOf(agent)).cases).toHaveLength(0);
    });

    it('ends a run as done with its metrics when the model answer holds NUL and a lone surrogate', async () => {
      const agent = await newAgent();
      await addCase(agent, 'dirty-answer');
      const NUL = String.fromCharCode(0);
      const LONE = String.fromCharCode(0xd800);
      const f = (file: string, title: string) => ({
        id: randomUUID(), severity: 'CRITICAL', category: 'security', title, file,
        start_line: 2, end_line: 2, rationale: `why${NUL}${LONE} because`, confidence: 0.9,
      });
      llm.dirty = {
        verdict: 'comment',
        summary: 's',
        score: 80,
        findings: [f('src/a.ts', `Bad${NUL}${LONE} title`), f('not/in/diff.ts', `Gone${NUL}`)],
      };
      try {
        const started = await startRun(agent, {});
        expect(started.statusCode).toBe(202);
        const done = await settle(body<EvalRunSummary>(started).id);
        expect(done.status).toBe('done');
        expect(done.error).toBeNull();
        expect(done.recall).toBe(1);
        expect(done.results).toHaveLength(1);
        const stored = JSON.stringify(done.results);
        expect(stored).not.toContain('\\u0000');
        expect(stored).not.toContain('\\ud800');
        expect(done.results[0]?.kept[0]?.finding.title).toBe('Bad title');
      } finally {
        llm.dirty = null;
      }
    });

    it('leaves past runs unchanged when a case is deleted (AC-16)', async () => {
      const agent = await newAgent();
      const doomed = await addCase(agent, 'doomed');
      const run = body<EvalRunSummary>(await startRun(agent));
      const before = await settle(run.id);
      expect((await call('DELETE', `/eval/cases/${doomed.id}`)).statusCode).toBe(200);
      expect((await listOf(agent)).cases).toEqual([]);
      expect(await detailOf(run.id)).toEqual(before);
      expect(before.cases.map((c) => [c.id, c.name, c.input_diff])).toEqual([[doomed.id, 'doomed', A_DIFF]]);
      expect(before.results).toHaveLength(1);
    });

    it('stores a case from a draft whose source finding is later deleted, and still edits it (AC-51)', async () => {
      const agent = await newAgent();
      const { findingId } = await newFinding({ agentId: agent });
      const draft = body<EvalCaseDraft>(await draftOf(findingId)).case;
      const created = body<EvalCase>(await call('POST', `/agents/${agent}/eval-cases`, draft));
      expect(created.source_finding_id).toBe(findingId);
      await pg.handle.db.delete(t.findings).where(eq(t.findings.id, findingId));
      const edited = await call('PUT', `/eval/cases/${created.id}`, { ...draft, notes: 'still editable' });
      expect(edited.statusCode).toBe(200);
      expect(body<EvalCase>(edited)).toMatchObject({ source_finding_id: findingId, notes: 'still editable' });
    });
  });

  // ---- runs (AC-21, AC-22, AC-23, AC-25, AC-26)

  describe('runs', () => {
    it('refuses a run of an agent without cases with 409 eval_no_cases and stores no run (AC-25)', async () => {
      const agent = await newAgent();
      const res = await startRun(agent);
      expect([res.statusCode, code(res)]).toEqual([409, 'eval_no_cases']);
      expect(body<EvalRunSummary[]>(await call('GET', `/agents/${agent}/eval-runs`))).toEqual([]);
    });

    it('starts with 202 and the summary at once, snapshots everything, and serves it in the detail (AC-21, AC-23)', async () => {
      const agent = await newAgent({ strategy: 'single-pass' });
      const [one, two, off] = await Promise.all([
        newSkill(`snap-one-${agent}`, 'one body'),
        newSkill(`snap-two-${agent}`, 'two body'),
        newSkill(`snap-off-${agent}`, 'off body', { enabled: false }),
      ]);
      await newSkill(`snap-unlinked-${agent}`, 'unlinked body');
      expect((await call('POST', `/agents/${agent}/skills`, { skill_ids: [two, off, one] })).statusCode).toBe(200);
      const first = await addCase(agent, 'c1');
      const second = await addCase(agent, 'c2');
      let runId = '';
      await gated(async () => {
        const res = await startRun(agent, { trials: 2 });
        expect(res.statusCode).toBe(202);
        const summary = body<EvalRunSummary>(res);
        runId = summary.id;
        expect(summary).toMatchObject({
          agent_id: agent,
          provider: 'openai',
          model: 'gpt-4.1',
          dataset_version: 2,
          trials: 2,
          status: 'running',
          trials_total: 4,
          cases_total: 2,
        });
        const running = await detailOf(summary.id);
        expect(running.config.system_prompt).toBe('Original prompt.');
        expect(running.config.strategy).toBe('single-pass');
        expect(running.config.skills.map((s) => [s.name, s.version, s.body])).toEqual([
          [`snap-two-${agent}`, 1, 'two body'],
          [`snap-one-${agent}`, 1, 'one body'],
        ]);
        expect(running.cases.map((c) => [c.id, c.name])).toEqual([[first.id, 'c1'], [second.id, 'c2']]);
        expect(running.agent_name).toContain('Eval Routes Agent');
      });
      expect((await settle(runId)).status).toBe('done');
    });

    it('answers one 202 and one 409 eval_run_in_progress to two starts at once (AC-26)', async () => {
      const agent = await newAgent();
      await addCase(agent, 'only');
      let live = '';
      await gated(async () => {
        const [a, b] = await Promise.all([startRun(agent), startRun(agent)]);
        live = body<EvalRunSummary>(a.statusCode === 202 ? a : b).id;
        expect([a.statusCode, b.statusCode].sort()).toEqual([202, 409]);
        const refused = a.statusCode === 409 ? a : b;
        expect(code(refused)).toBe('eval_run_in_progress');
        expect(body<EvalRunSummary[]>(await call('GET', `/agents/${agent}/eval-runs`))).toHaveLength(1);
      });
      await settle(live);
    });

    it('executes only from the snapshot when the case, prompt and skill change during the run (AC-22)', async () => {
      const agent = await newAgent();
      const skill = await newSkill(`frozen-${agent}`, 'frozen skill body');
      await call('POST', `/agents/${agent}/skills`, { skill_ids: [skill] });
      const only = await addCase(agent, 'frozen-case');
      await gated(async () => {
        const before = llm.requests.length;
        const summary = body<EvalRunSummary>(await startRun(agent));
        const frozen = await detailOf(summary.id);
        await waitFor(() => llm.requests.length > before);
        expect((await call('PUT', `/eval/cases/${only.id}`, payloadOf('frozen-case', { input_meta: { title: 'EDITED', body: 'EDITED' } }))).statusCode).toBe(200);
        expect((await call('PUT', `/agents/${agent}`, { system_prompt: 'EDITED prompt.' })).statusCode).toBe(200);
        expect((await call('PUT', `/skills/${skill}`, { body: 'EDITED skill body' })).statusCode).toBe(200);
        llm.release();
        const done = await settle(summary.id);
        expect(done.status).toBe('done');
        const sent = JSON.stringify(llm.requests[before]?.messages);
        expect(sent).toContain('Original prompt.');
        expect(sent).toContain('frozen skill body');
        expect(sent).not.toContain('EDITED');
        expect({ config: done.config, cases: done.cases }).toEqual({ config: frozen.config, cases: frozen.cases });
        expect(llm.requests.length).toBe(before + 1);
      });
    });

    it('keeps cases and runs when a skill, a finding, a review and a pull request are deleted (AC-51)', async () => {
      const agent = await newAgent();
      const skill = await newSkill(`keep-${agent}`, 'keep skill body');
      await call('POST', `/agents/${agent}/skills`, { skill_ids: [skill] });
      const { findingId, reviewId, prId } = await newFinding({ agentId: agent });
      const draft = body<EvalCaseDraft>(await draftOf(findingId)).case;
      const created = body<EvalCase>(await call('POST', `/agents/${agent}/eval-cases`, draft));
      const run = await settle(body<EvalRunSummary>(await startRun(agent)).id);
      const snapshot = { cases: await listOf(agent), run };

      expect((await call('DELETE', `/skills/${skill}`)).statusCode).toBe(200);
      await pg.handle.db.delete(t.findings).where(eq(t.findings.id, findingId));
      await pg.handle.db.delete(t.reviews).where(eq(t.reviews.id, reviewId));
      await pg.handle.db.delete(t.pullRequests).where(eq(t.pullRequests.id, prId));

      expect(await listOf(agent)).toEqual(snapshot.cases);
      expect(await detailOf(run.id)).toEqual(snapshot.run);
      expect(snapshot.cases.cases[0]).toMatchObject({ id: created.id, input_diff: draft.input_diff });
      expect(run.config.skills.map((s) => [s.name, s.body])).toEqual([[`keep-${agent}`, 'keep skill body']]);
    });

    it('deletes the cases, runs and results with the agent, and starts no further trial (AC-50)', async () => {
      const agent = await newAgent();
      for (let i = 1; i <= 5; i++) await addCase(agent, `c${i}`);
      const finished = await settle(body<EvalRunSummary>(await startRun(agent)).id);
      await gated(async () => {
        const before = llm.requests.length;
        const live = body<EvalRunSummary>(await startRun(agent, { trials: 2 }));
        await waitFor(() => llm.requests.length === before + 3);
        expect((await call('DELETE', `/agents/${agent}`)).statusCode).toBe(200);
        llm.release();
        await wait(300);
        expect(llm.requests.length).toBe(before + 3);
        expect((await call('GET', `/eval/runs/${live.id}`)).statusCode).toBe(404);
      });
      const db = pg.handle.db;
      const runIds = [finished.id];
      expect(await db.select().from(t.evalRuns).where(eq(t.evalRuns.agentId, agent))).toEqual([]);
      expect(await db.select().from(t.evalCases).where(eq(t.evalCases.ownerId, agent))).toEqual([]);
      expect(await db.select().from(t.evalDatasets).where(eq(t.evalDatasets.agentId, agent))).toEqual([]);
      expect(await db.select().from(t.evalRunResults).where(inArray(t.evalRunResults.runId, runIds))).toEqual([]);
    });

    it('lists runs newest first, and the dashboard holds every agent and the latest 20 runs of all (AC-45)', async () => {
      const a = await newAgent();
      const b = await newAgent();
      const idle = await newAgent();
      await addCase(a, 'a-case');
      await addCase(b, 'b-case');
      const ids: string[] = [];
      for (let i = 0; i < 11; i++) {
        for (const agent of [a, b]) ids.push((await settle(body<EvalRunSummary>(await startRun(agent)).id)).id);
      }
      const history = body<EvalRunSummary[]>(await call('GET', `/agents/${a}/eval-runs`));
      expect(history).toHaveLength(11);
      expect(history.map((r) => r.id)).toEqual(ids.filter((_, i) => i % 2 === 0).reverse());

      const board = body<EvalDashboard>(await call('GET', '/eval/dashboard'));
      expect(board.recent_runs).toHaveLength(20);
      expect(board.recent_runs.map((r) => r.id)).toEqual(ids.slice(-20).reverse());
      const byId = new Map(board.agents.map((x) => [x.id, x]));
      expect(byId.get(a)?.latest_run?.id).toBe(ids[ids.length - 2]);
      expect(byId.get(b)?.latest_run?.id).toBe(ids[ids.length - 1]);
      expect(byId.get(idle)?.latest_run).toBeNull();
      expect(board.recent_runs.every((r) => r.status === 'done')).toBe(true);
    });

    it('answers 429 to the 11th start in a minute (NFR-1)', async () => {
      const agent = await newAgent();
      // The global rate-limit plugin is off under NODE_ENV=test: a second app with it on.
      const limited = await buildApp({
        config: configOf({ nodeEnv: 'development' }),
        db: pg.handle.db,
        overrides: overrides(),
      });
      try {
        const codes: number[] = [];
        for (let i = 0; i < 11; i++) {
          const res = await limited.inject({ method: 'POST', url: `/agents/${agent}/eval-runs`, payload: {} });
          codes.push(res.statusCode);
        }
        expect(codes.slice(0, 10)).toEqual(Array(10).fill(409));
        expect(codes[10]).toBe(429);
      } finally {
        await limited.close();
      }
    });

    it('rejects trials out of 1..5 with 422', async () => {
      const agent = await newAgent();
      await addCase(agent, 'trials');
      for (const trials of [0, 6, 1.5]) expect((await startRun(agent, { trials })).statusCode).toBe(422);
      expect(body<EvalRunSummary[]>(await call('GET', `/agents/${agent}/eval-runs`))).toEqual([]);
    });
  });

  // ---- last outcome (AC-13, AC-14)

  describe('last outcome of a case', () => {
    it('reads passed and failed after a run, outdated only after a content edit, and null for a new case (AC-13, AC-14)', async () => {
      const agent = await newAgent();
      const mustFind = await addCase(agent, 'finds-b');
      const mustNot = await addCase(agent, 'no-flag', { expectation: { type: 'must_not_flag', file: 'src/a.ts', start_line: null, end_line: null } });
      const run = body<EvalRunSummary>(await startRun(agent));
      expect((await settle(run.id)).status).toBe('done');

      const outcomes = async () => new Map((await listOf(agent)).cases.map((c) => [c.name, c.last_outcome]));
      expect(await outcomes()).toEqual(
        new Map([
          ['finds-b', { source: 'run', run_id: run.id, outcome: 'failed', trials: 1, trials_passed: 0, matched: 0, outdated: false }],
          ['no-flag', { source: 'run', run_id: run.id, outcome: 'passed', trials: 1, trials_passed: 1, matched: 0, outdated: false }],
        ]),
      );

      // A label-only edit (name, notes) keeps the outcome current.
      const label = await call('PUT', `/eval/cases/${mustNot.id}`, payloadOf('no-flag-renamed', { expectation: { type: 'must_not_flag', file: 'src/a.ts', start_line: null, end_line: null }, notes: 'a note' }));
      expect(label.statusCode).toBe(200);
      expect(body<EvalCase>(label).last_outcome).toMatchObject({ run_id: run.id, outdated: false });
      expect((await outcomes()).get('no-flag-renamed')).toMatchObject({ outcome: 'passed', outdated: false });

      // A content edit marks that case, and only that case, outdated.
      const content = await call('PUT', `/eval/cases/${mustFind.id}`, payloadOf('finds-b', { input_meta: { title: 'Changed title', body: 'Adds b.' } }));
      expect(content.statusCode).toBe(200);
      const after = await outcomes();
      expect(after.get('finds-b')).toMatchObject({ run_id: run.id, outcome: 'failed', outdated: true });
      expect(after.get('no-flag-renamed')).toMatchObject({ outdated: false });

      // A case added after the run has no outcome.
      await addCase(agent, 'added-later');
      expect((await outcomes()).get('added-later')).toBeNull();
    });
  });

  // ---- reads call no one (NFR-8)

  describe('screen reads call neither the model, GitHub nor git (NFR-8)', () => {
    /** Wraps an object so that every method call is counted. */
    const counted = <T extends object>(target: T, calls: string[]): T =>
      new Proxy(target, {
        get(obj, prop, receiver) {
          const value = Reflect.get(obj, prop, receiver);
          if (typeof value !== 'function') return value;
          return (...args: unknown[]) => {
            calls.push(String(prop));
            return (value as (...a: unknown[]) => unknown).apply(obj, args);
          };
        },
      });

    it('serves the case list, runs, run detail and dashboard with no provider, GitHub or git call', async () => {
      const agent = await newAgent();
      await addCase(agent, 'read-only');
      const run = body<EvalRunSummary>(await startRun(agent));
      await settle(run.id);

      const seen: string[] = [];
      const spyLlm = new MockLLMProvider('openai', { structured: REVIEW });
      const spied = await buildApp({
        config: configOf(),
        db: pg.handle.db,
        overrides: {
          embedder: new MockEmbedder(),
          git: counted(new SwitchGit({ diff: PR_DIFF }), seen),
          github: counted(new MockGitHubClient(), seen),
          llm: { openai: spyLlm, openrouter: spyLlm, anthropic: spyLlm },
        },
      });
      try {
        const urls = [
          `/agents/${agent}/eval-cases`,
          `/agents/${agent}/eval-runs`,
          `/eval/runs/${run.id}`,
          '/eval/dashboard',
        ];
        for (const url of urls) {
          const res = await spied.inject({ method: 'GET', url });
          expect([url, res.statusCode]).toEqual([url, 200]);
        }
        expect(spyLlm.calls).toEqual([]);
        expect(seen).toEqual([]);
      } finally {
        await spied.close();
      }
    });
  });

  // ---- boot clean-up (AC-31)

  describe('boot clean-up', () => {
    it('a new buildApp ends a running run as failed, keeping its results and cost, with no metrics (AC-31)', async () => {
      const agent = await newAgent();
      const stored = await addCase(agent, 'interrupted');
      const started = await repo.startRun({
        workspaceId: ws,
        agentId: agent,
        agentName: 'Agent',
        agentVersion: 1,
        provider: 'openai',
        model: 'gpt-4.1',
        trials: 2,
        config: { system_prompt: 'p', strategy: 'single-pass', skills: [] },
      });
      if (started.kind !== 'ok') throw new Error(`run not started: ${started.kind}`);
      const result: EvalTrialResult = {
        case_id: stored.id,
        trial: 1,
        status: 'answered',
        error: null,
        pass: true,
        kept: [],
        dropped: [],
        duration_ms: 5,
        tokens_in: 10,
        tokens_out: 4,
        cost_usd: 0.25,
      };
      expect(await repo.saveResult(started.run.id, result)).toBe(true);
      expect((await detailOf(started.run.id)).status).toBe('running');

      const restarted = await buildApp({ config: configOf(), db: pg.handle.db, overrides: overrides() });
      try {
        const after = body<EvalRunDetail>(await restarted.inject({ method: 'GET', url: `/eval/runs/${started.run.id}` }));
        expect(after).toMatchObject({
          status: 'failed',
          error: 'interrupted by a server restart',
          recall: null,
          precision: null,
          grounding_pass_rate: null,
          findings_kept: 0,
          cases_passed: 0,
          tokens_in: 10,
          tokens_out: 4,
          cost_usd: 0.25,
        });
        expect(after.results).toHaveLength(1);
        // Not resumed, and the agent can start a new run.
        expect(llm.requests.length).toBeGreaterThan(0);
        const next = await restarted.inject({ method: 'POST', url: `/agents/${agent}/eval-runs`, payload: {} });
        expect(next.statusCode).toBe(202);
        await settle(body<EvalRunSummary>(next).id);
      } finally {
        await restarted.close();
      }
    });
  });

  describe('boot clean-up log (NFR-5)', () => {
    it('writes one end-of-run record per reaped run, from the stored results, with no text', async () => {
      const agent = await newAgent();
      const a = await addCase(agent, 'logged-a');
      const b = await addCase(agent, 'logged-b');
      const started = await repo.startRun({
        workspaceId: ws, agentId: agent, agentName: 'Agent', agentVersion: 1, provider: 'openai', model: 'gpt-4.1',
        trials: 1, config: { system_prompt: 'p', strategy: 'single-pass', skills: [] },
      });
      if (started.kind !== 'ok') throw new Error(`run not started: ${started.kind}`);
      const result = (caseId: string, over: Partial<EvalTrialResult>): EvalTrialResult => ({
        case_id: caseId, trial: 1, status: 'answered', error: null, pass: true, kept: [], dropped: [],
        duration_ms: 5, tokens_in: 10, tokens_out: 4, cost_usd: 0.25, ...over,
      });
      await repo.saveResult(started.run.id, result(a.id, {}));
      await repo.saveResult(started.run.id, result(b.id, { status: 'error', pass: null, error: 'secret prompt text', cost_usd: null }));

      const info: unknown[][] = [];
      const log = { info: (...args: unknown[]) => void info.push(args), warn: () => {}, error: () => {}, debug: () => {} };
      const reaped = await new EvalService(app.container, log).reapStaleRuns();
      expect(reaped).toBeGreaterThanOrEqual(1);
      const mine = info.filter(([rec]) => (rec as { run_id: string }).run_id === started.run.id);
      expect(mine).toEqual([
        [
          {
            run_id: started.run.id,
            agent_id: agent,
            status: 'failed',
            calls_answered: 1,
            calls_failed: 1,
            trials_finished: 2,
            trials_total: 2,
            cases_passed: 0,
            cases_total: 2,
            duration_ms: expect.any(Number),
            tokens_in: 20,
            tokens_out: 8,
            cost_usd: 0.25,
            cost_complete: false,
          },
          'eval: run finished',
        ],
      ]);
      expect(JSON.stringify(info)).not.toContain('secret prompt text');
    });
  });

  // ---- isolation (NFR-7): unknown and foreign ids are 404 on every route

  // ---- curated loader (AC-53)

  describe('curated loader', () => {
    const NAME = 'Security Reviewer';
    const countOf = async () => {
      const [agent] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.name, NAME));
      if (!agent) throw new Error('no agent');
      return { agentId: agent.id, list: await listOf(agent.id) };
    };

    it('adds the curated cases, and a second load adds 0 and keeps the version', async () => {
      const first = await loadEvalCases(pg.handle.db, NAME);
      expect(first.added).toBe(10);
      expect(first.skipped).toEqual([]);
      const afterFirst = (await countOf()).list;
      expect(afterFirst.cases).toHaveLength(10);
      expect(afterFirst.dataset_version).toBe(first.datasetVersion);

      const second = await loadEvalCases(pg.handle.db, NAME);
      expect(second.added).toBe(0);
      expect(second.skipped).toHaveLength(10);
      expect(second.datasetVersion).toBe(first.datasetVersion);
      expect((await countOf()).list.cases).toHaveLength(10);
    });

    it('rejects an unknown agent, a file of another agent and an invalid case, and stores nothing', async () => {
      const dir = await mkdtemp(join(tmpdir(), 'eval-load-'));
      try {
        const before = (await countOf()).list;
        await expect(loadEvalCases(pg.handle.db, 'No Such Agent')).rejects.toThrow(/not found/);
        const other = join(dir, 'other.json');
        await writeFile(other, JSON.stringify({ agent: 'General Reviewer', cases: [payloadOf('x')] }));
        await expect(loadEvalCases(pg.handle.db, NAME, other)).rejects.toThrow(/belongs to agent/);
        const bad = join(dir, 'bad.json');
        const invalid = payloadOf('fresh-valid-case');
        const broken = { ...payloadOf('broken-case'), expectation: { type: 'must_find', file: 'a.ts', start_line: 0, end_line: 1 } };
        await writeFile(bad, JSON.stringify({ agent: NAME, cases: [invalid, broken] }));
        await expect(loadEvalCases(pg.handle.db, NAME, bad)).rejects.toThrow();
        await expect(loadEvalCases(pg.handle.db, NAME, join(dir, 'missing.json'))).rejects.toThrow(/not found/);
        const after = (await countOf()).list;
        expect(after.cases.map((c) => c.name).sort()).toEqual(before.cases.map((c) => c.name).sort());
        expect(after.dataset_version).toBe(before.dataset_version);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    });
  });

  // ---- test run of one unsaved case (AC-55 to AC-60)

  describe('test run of one case', () => {
    const startTrial = (agentId: string, payload: unknown = payloadOf('probe')) =>
      call('POST', `/agents/${agentId}/eval-case-trials`, payload);
    const trialOf = async (id: string) => {
      const res = await call('GET', `/eval/case-trials/${id}`);
      expect(res.statusCode).toBe(200);
      return body<EvalCaseTrial>(res);
    };
    const settleTrial = async (id: string) => {
      await waitFor(async () => (await trialOf(id)).status === 'finished');
      return trialOf(id);
    };
    /** Starts a test run and waits until it ended. */
    async function ranTrial(agentId: string, payload: EvalCaseInput = payloadOf('probe')) {
      const res = await startTrial(agentId, payload);
      expect(res.statusCode).toBe(202);
      return settleTrial(body<EvalCaseTrial>(res).id);
    }
    const save = (agentId: string, payload: EvalCaseInput, trialId: string | null) =>
      call('POST', `/agents/${agentId}/eval-cases`, { ...payload, trial_id: trialId });
    const rows = async () => ({
      cases: (await pg.handle.db.select().from(t.evalCases)).length,
      runs: (await pg.handle.db.select().from(t.evalRuns)).length,
      results: (await pg.handle.db.select().from(t.evalRunResults)).length,
      datasets: await pg.handle.db.select().from(t.evalDatasets),
    });
    const TRIAL_OUTCOME = { source: 'trial', run_id: null, outcome: 'failed', trials: 1, trials_passed: 0, matched: 0, outdated: false };

    it('reviews once with the agent, shows running then finished, and stores nothing (AC-56, AC-57)', async () => {
      const agent = await newAgent();
      await addCase(agent, 'existing');
      const before = { list: await listOf(agent), runs: await call('GET', `/agents/${agent}/eval-runs`), board: await call('GET', '/eval/dashboard'), rows: await rows() };
      const calls = llm.requests.length;
      await gated(async () => {
        const res = await startTrial(agent);
        expect(res.statusCode).toBe(202);
        expect(body<EvalCaseTrial>(res)).toMatchObject({ agent_id: agent, model: 'gpt-4.1', status: 'running', result: null });
        expect(await trialOf(body<EvalCaseTrial>(res).id)).toMatchObject({ status: 'running', result: null });
      });
      await waitFor(() => llm.requests.length > calls);
      const last = await ranTrial(agent);
      expect(last.result).toMatchObject({ status: 'answered', pass: false, trial: 1 });
      expect(JSON.stringify(llm.requests.at(-1)?.messages)).toContain('Original prompt.');
      expect(await listOf(agent)).toEqual(before.list);
      expect((await call('GET', `/agents/${agent}/eval-runs`)).payload).toBe(before.runs.payload);
      expect((await call('GET', '/eval/dashboard')).payload).toBe(before.board.payload);
      expect(await rows()).toEqual(before.rows);
    });

    it('refuses an invalid case with 422 at its field and makes no model call (AC-56)', async () => {
      const agent = await newAgent();
      const calls = llm.requests.length;
      for (const bad of [
        payloadOf('probe', { expectation: { type: 'must_find', file: 'src/missing.ts', start_line: 2, end_line: 2 } }),
        payloadOf('probe', { expectation: { type: 'must_find', file: 'src/a.ts', start_line: 40, end_line: 41 } }),
        payloadOf('probe', { input_diff: 'not a diff' }),
      ]) {
        const res = await startTrial(agent, bad);
        expect([res.statusCode, code(res)]).toEqual([422, 'eval_case_invalid']);
      }
      expect(llm.requests.length).toBe(calls);
    });

    it('answers 429 to the 11th request in a minute', async () => {
      const agent = await newAgent();
      const limited = await buildApp({ config: configOf({ nodeEnv: 'development' }), db: pg.handle.db, overrides: overrides() });
      try {
        const codes: number[] = [];
        for (let i = 0; i < 11; i++) {
          const res = await limited.inject({ method: 'POST', url: `/agents/${agent}/eval-case-trials`, payload: payloadOf('probe', { input_diff: 'x' }) });
          codes.push(res.statusCode);
        }
        expect(codes.slice(0, 10)).toEqual(Array(10).fill(422));
        expect(codes[10]).toBe(429);
      } finally {
        await limited.close();
      }
    });

    it('stores the result with the saved case as outcome source trial, for a new and for a saved case (AC-58)', async () => {
      const agent = await newAgent();
      const runsBefore = body<EvalRunSummary[]>(await call('GET', `/agents/${agent}/eval-runs`));
      const trial = await ranTrial(agent, payloadOf('with-trial'));
      const created = await save(agent, payloadOf('with-trial'), trial.id);
      expect(created.statusCode).toBe(201);
      expect(body<EvalCase>(created).last_outcome).toEqual(TRIAL_OUTCOME);
      expect((await listOf(agent)).cases[0]?.last_outcome).toEqual(TRIAL_OUTCOME);
      expect(body<EvalRunSummary[]>(await call('GET', `/agents/${agent}/eval-runs`))).toEqual(runsBefore);

      const plain = await addCase(agent, 'saved-plain');
      expect(plain.last_outcome).toBeNull();
      const second = await ranTrial(agent, payloadOf('saved-plain'));
      const put = await call('PUT', `/eval/cases/${plain.id}`, { ...payloadOf('saved-plain'), trial_id: second.id });
      expect(put.statusCode).toBe(200);
      expect(body<EvalCase>(put).last_outcome).toEqual(TRIAL_OUTCOME);
    });

    it('saves normally without the result when the content changed, the run is unfinished, or the id is unknown or of another agent (AC-59, AC-60)', async () => {
      const agent = await newAgent();
      const ran = await ranTrial(agent, payloadOf('x'));
      const changed = await save(agent, payloadOf('changed', { input_meta: { title: 'Other title', body: 'Adds b.', head_sha: null } }), ran.id);
      expect([changed.statusCode, body<EvalCase>(changed).last_outcome]).toEqual([201, null]);
      const unknown = await save(agent, payloadOf('unknown'), randomUUID());
      expect([unknown.statusCode, body<EvalCase>(unknown).last_outcome]).toEqual([201, null]);

      const otherAgent = await newAgent();
      const foreignTrial = await ranTrial(otherAgent, payloadOf('agent-scope'));
      const crossed = await save(agent, payloadOf('agent-scope'), foreignTrial.id);
      expect([crossed.statusCode, body<EvalCase>(crossed).last_outcome]).toEqual([201, null]);
      // The same trial does count for its own agent.
      expect(body<EvalCase>(await save(otherAgent, payloadOf('agent-scope'), foreignTrial.id)).last_outcome).toEqual(TRIAL_OUTCOME);

      let unfinishedId = '';
      await gated(async () => {
        unfinishedId = body<EvalCaseTrial>(await startTrial(agent, payloadOf('later'))).id;
        const early = await save(agent, payloadOf('later'), unfinishedId);
        expect([early.statusCode, body<EvalCase>(early).last_outcome]).toEqual([201, null]);
      });
      await settleTrial(unfinishedId);
      expect((await listOf(agent)).cases.map((c) => [c.name, c.last_outcome])).toEqual([
        ['changed', null],
        ['unknown', null],
        ['agent-scope', null],
        ['later', null],
      ]);
      // An update with an unusable id leaves the case outcome as it is: still none.
      const stale = await call('PUT', `/eval/cases/${body<EvalCase>(changed).id}`, { ...payloadOf('changed'), trial_id: randomUUID() });
      expect([stale.statusCode, body<EvalCase>(stale).last_outcome]).toEqual([200, null]);
    });

    it('ignores the test run of another workspace even with its id (AC-60)', async () => {
      const [foreignAgent] = await pg.handle.db
        .insert(t.agents)
        .values({ workspaceId: otherWs, name: `trial-foreign-${++n}`, provider: 'openai', model: 'm', systemPrompt: 'p' })
        .returning();
      if (!foreignAgent) throw new Error('no agent');
      const service = new EvalService(app.container);
      const started = await service.startTrial(otherWs, foreignAgent.id, payloadOf('shared-name'));
      await waitFor(() => service.getTrial(otherWs, started.id).status === 'finished');
      expect(() => service.getTrial(ws, started.id)).toThrow(/not found/i);
      // Same agent id and id of the trial, but the wrong workspace: nothing is taken over.
      const own = await service.createCase(ws, await newAgent(), { ...payloadOf('shared-name'), trial_id: started.id });
      expect(own.last_outcome).toBeNull();
      const control = await service.createCase(otherWs, foreignAgent.id, { ...payloadOf('shared-name'), trial_id: started.id });
      expect(control.last_outcome).toMatchObject({ source: 'trial' });
    });

    it('is replaced by a later run, and replaces an earlier run (AC-58)', async () => {
      const agent = await newAgent();
      const trial = await ranTrial(agent, payloadOf('order'));
      const created = body<EvalCase>(await save(agent, payloadOf('order'), trial.id));
      expect(created.last_outcome?.source).toBe('trial');
      await wait(5);
      const run = body<EvalRunSummary>(await startRun(agent));
      expect((await settle(run.id)).status).toBe('done');
      expect((await listOf(agent)).cases[0]?.last_outcome).toMatchObject({ source: 'run', run_id: run.id });

      await wait(5);
      const later = await ranTrial(agent, payloadOf('order'));
      const put = await call('PUT', `/eval/cases/${created.id}`, { ...payloadOf('order'), trial_id: later.id });
      expect(body<EvalCase>(put).last_outcome).toEqual(TRIAL_OUTCOME);
      expect((await listOf(agent)).cases[0]?.last_outcome).toEqual(TRIAL_OUTCOME);
    });

    it('tests a case whose source finding no longer exists (AC-51, AC-55)', async () => {
      const agent = await newAgent();
      const trial = await ranTrial(agent, payloadOf('finding-gone', { source_finding_id: randomUUID() }));
      expect(trial.result?.status).toBe('answered');
    });

    it('does not replace a newer saved test run with an older one of the same content', async () => {
      const agent = await newAgent();
      const older = await ranTrial(agent, payloadOf('two-tabs'));
      await wait(5);
      const newer = await ranTrial(agent, payloadOf('two-tabs'));
      const created = body<EvalCase>(await save(agent, payloadOf('two-tabs'), newer.id));
      await call('PUT', `/eval/cases/${created.id}`, { ...payloadOf('two-tabs'), trial_id: older.id });
      const [row] = await pg.handle.db.select().from(t.evalCases).where(eq(t.evalCases.id, created.id));
      expect(row?.lastTrial).toMatchObject({ result: { case_id: newer.id } });
    });

    it('is outdated after a content edit and stays current after a rename (AC-14, AC-58)', async () => {
      const agent = await newAgent();
      const trial = await ranTrial(agent, payloadOf('edit-me'));
      const created = body<EvalCase>(await save(agent, payloadOf('edit-me'), trial.id));
      const renamed = await call('PUT', `/eval/cases/${created.id}`, payloadOf('renamed', { notes: 'n' }));
      expect(body<EvalCase>(renamed).last_outcome).toEqual(TRIAL_OUTCOME);
      const edited = await call('PUT', `/eval/cases/${created.id}`, payloadOf('renamed', { input_meta: { title: 'New title', body: 'Adds b.', head_sha: null } }));
      expect(body<EvalCase>(edited).last_outcome).toEqual({ ...TRIAL_OUTCOME, outdated: true });
      expect((await listOf(agent)).cases[0]?.last_outcome).toEqual({ ...TRIAL_OUTCOME, outdated: true });
    });

    it('ends as error when the model fails or the provider is not configured, never stuck running (AC-56)', async () => {
      const agent = await newAgent();
      llm.failWith = new Error('model exploded');
      try {
        const failed = await ranTrial(agent, payloadOf('boom'));
        expect(failed.result).toMatchObject({ status: 'error', pass: null });
        expect(failed.result?.error).toContain('model exploded');
      } finally {
        llm.failWith = null;
      }
      const spy = vi.spyOn(app.container, 'llm').mockRejectedValueOnce(new Error('provider openai is not configured'));
      try {
        const missing = await ranTrial(agent, payloadOf('no-provider'));
        expect(missing.status).toBe('finished');
        expect(missing.result).toMatchObject({ status: 'error', pass: null, tokens_in: 0 });
        expect(missing.result?.error).toContain('not configured');
        const saved = await save(agent, payloadOf('no-provider'), missing.id);
        expect(body<EvalCase>(saved).last_outcome).toMatchObject({ source: 'trial', outcome: 'error' });
      } finally {
        spy.mockRestore();
      }
    });

    it('refuses the 4th test run at once with 409 eval_trial_busy, and accepts one when they ended', async () => {
      const agent = await newAgent();
      const ids: string[] = [];
      await gated(async () => {
        for (let i = 0; i < 3; i++) {
          const res = await startTrial(agent);
          expect(res.statusCode).toBe(202);
          ids.push(body<EvalCaseTrial>(res).id);
        }
        const fourth = await startTrial(await newAgent());
        expect([fourth.statusCode, code(fourth)]).toEqual([409, 'eval_trial_busy']);
      });
      for (const id of ids) await settleTrial(id);
      expect((await startTrial(agent)).statusCode).toBe(202);
    });
  });

  describe('unknown and foreign ids', () => {
    it('are 404 on every route with an id, and a foreign row stays untouched', async () => {
      const [foreignAgent] = await pg.handle.db
        .insert(t.agents)
        .values({ workspaceId: otherWs, name: `foreign-${++n}`, provider: 'openai', model: 'm', systemPrompt: 'p' })
        .returning();
      if (!foreignAgent) throw new Error('no agent');
      const made = await repo.createCase(otherWs, foreignAgent.id, payloadOf('foreign-case'));
      if (made.kind !== 'ok') throw new Error('no case');
      const run = await repo.startRun({
        workspaceId: otherWs,
        agentId: foreignAgent.id,
        agentName: 'Foreign',
        agentVersion: 1,
        provider: 'openai',
        model: 'm',
        trials: 1,
        config: { system_prompt: 'p', strategy: 'single-pass', skills: [] },
      });
      if (run.kind !== 'ok') throw new Error('no run');
      const foreignFinding = await newFinding({ agentId: foreignAgent.id, workspaceId: otherWs });
      const ownAgent = await newAgent();

      const routes = (agentId: string, caseId: string, runId: string, findingId: string) => [
        ['GET', `/findings/${findingId}/eval-case-draft`, undefined],
        ['GET', `/agents/${agentId}/eval-cases`, undefined],
        ['POST', `/agents/${agentId}/eval-cases`, payloadOf('probe')],
        ['PUT', `/eval/cases/${caseId}`, payloadOf('probe')],
        ['DELETE', `/eval/cases/${caseId}`, undefined],
        ['POST', `/agents/${agentId}/eval-runs`, {}],
        ['GET', `/agents/${agentId}/eval-runs`, undefined],
        ['GET', `/eval/runs/${runId}`, undefined],
        ['POST', `/agents/${agentId}/eval-case-trials`, payloadOf('probe')],
        ['GET', `/eval/case-trials/${runId}`, undefined],
      ] as const;
      const unknown = routes(randomUUID(), randomUUID(), randomUUID(), randomUUID());
      const foreign = routes(foreignAgent.id, made.case.id, run.run.id, foreignFinding.findingId);
      for (const [label, set] of [['unknown', unknown], ['foreign', foreign]] as const) {
        for (const [method, url, payload] of set) {
          const res = await call(method, url, payload);
          expect([label, method, url.replace(/[0-9a-f-]{36}/g, ':id'), res.statusCode]).toEqual([
            label,
            method,
            url.replace(/[0-9a-f-]{36}/g, ':id'),
            404,
          ]);
        }
      }
      // A finding of another workspace cannot be the source of an own case either.
      const source = await call('POST', `/agents/${ownAgent}/eval-cases`, payloadOf('probe', { source_finding_id: foreignFinding.findingId }));
      expect(source.statusCode).toBe(404);
      expect((await listOf(ownAgent)).cases).toEqual([]);
      // Nothing of the other workspace changed, and the dashboard does not show it.
      expect((await repo.getCase(otherWs, made.case.id))?.name).toBe('foreign-case');
      expect((await repo.listCases(otherWs, foreignAgent.id)).datasetVersion).toBe(1);
      expect(await repo.listRuns(otherWs, foreignAgent.id, 10)).toHaveLength(1);
      const board = body<EvalDashboard>(await call('GET', '/eval/dashboard'));
      expect(board.agents.map((x) => x.id)).not.toContain(foreignAgent.id);
      expect(board.recent_runs.map((r) => r.id)).not.toContain(run.run.id);
    });

    it('a malformed id is 422, not a server error', async () => {
      for (const url of ['/agents/nope/eval-cases', '/eval/runs/nope', '/findings/nope/eval-case-draft', '/eval/case-trials/nope']) {
        expect((await call('GET', url)).statusCode).toBe(422);
      }
    });
  });
});
