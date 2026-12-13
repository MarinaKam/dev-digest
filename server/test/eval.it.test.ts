import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { EvalCaseInput, EvalRunConfig, EvalTrialResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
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
      expect(scored?.run).toEqual({ id: first.run.id, datasetVersion: 1 });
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
      expect(reaped).toBeGreaterThanOrEqual(1);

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
      expect(await repo.reapRunningRuns('again')).toBe(0);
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
