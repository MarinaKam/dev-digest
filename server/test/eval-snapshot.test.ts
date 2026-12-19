import { describe, expect, it, vi } from 'vitest';
import type {
  CompletionResult,
  EvalRunConfig,
  EvalSnapshotCase,
  EvalTrialResult,
  LLMProvider,
  StructuredRequest,
  StructuredResult,
} from '@devdigest/shared';
import { EvalRunExecutor } from '../src/modules/eval/run-executor.js';
import type { EvalRunFinish, EvalRunSnapshot, EvalRunStore } from '../src/modules/eval/types.js';

const block = (path: string) =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,3 @@\n a\n+b\n c\n`;

const caseOf = (name: string, type: 'must_find' | 'must_not_flag' = 'must_find'): EvalSnapshotCase => ({
  id: `case-${name}`,
  name,
  input_diff: block(`${name}.ts`),
  input_meta: { title: `Title of ${name}`, body: `Body of ${name}` },
  expectation: { type, file: `${name}.ts`, start_line: 2, end_line: 2 },
});

const config = (): EvalRunConfig => ({
  system_prompt: 'You are the reviewer.',
  strategy: 'single-pass',
  skills: [{ name: 'sql', version: 3, description: 'SQL rules', body: 'Never concatenate SQL.' }],
});

const snapshotOf = (cases: EvalSnapshotCase[], trials = 1): EvalRunSnapshot => ({
  runId: 'run-1',
  agentId: 'agent-1',
  provider: 'openai',
  model: 'gpt-test',
  trials,
  datasetVersion: 4,
  config: config(),
  cases,
});

/** In-memory EvalRunStore; `live` is what a later edit changes, the run reads a copy. */
class MemoryStore implements EvalRunStore {
  saved: EvalTrialResult[] = [];
  finished: EvalRunFinish[] = [];
  active = true;
  failSaveWith: Error | null = null;
  failSnapshotWith: Error | null = null;
  constructor(public live: EvalRunSnapshot) {}
  async runSnapshot() {
    if (this.failSnapshotWith) throw this.failSnapshotWith;
    return structuredClone(this.live);
  }
  async runIsActive() {
    return this.active;
  }
  async saveResult(_runId: string, result: EvalTrialResult) {
    if (this.failSaveWith) throw this.failSaveWith;
    if (!this.active) return false;
    this.saved.push(result);
    return true;
  }
  async results() {
    return this.saved;
  }
  async finishRun(_runId: string, finish: EvalRunFinish) {
    this.finished.push(finish);
  }
}

type Script = (req: StructuredRequest<unknown>, n: number) => Promise<unknown> | unknown;

/** A provider that answers from a script and records every request. */
class ScriptedProvider implements LLMProvider {
  readonly id = 'openai' as const;
  requests: StructuredRequest<unknown>[] = [];
  inFlight = 0;
  maxInFlight = 0;
  constructor(private script: Script = () => review([])) {}
  async listModels() {
    return [];
  }
  async complete(): Promise<CompletionResult> {
    throw new Error('not used');
  }
  async embed() {
    return [];
  }
  async completeStructured<T>(req: StructuredRequest<T>): Promise<StructuredResult<T>> {
    this.requests.push(req as StructuredRequest<unknown>);
    this.inFlight++;
    this.maxInFlight = Math.max(this.maxInFlight, this.inFlight);
    try {
      await new Promise((r) => setTimeout(r, 5));
      const data = await this.script(req as StructuredRequest<unknown>, this.requests.length);
      return { data: data as T, model: req.model, tokensIn: 10, tokensOut: 5, costUsd: 0.01, raw: '{}' };
    } finally {
      this.inFlight--;
    }
  }
}

const finding = (file: string, line = 2) => ({
  id: `f-${file}`,
  severity: 'high',
  category: 'security',
  title: 'Issue',
  file,
  start_line: line,
  end_line: line,
  rationale: 'because',
  confidence: 0.9,
});
const review = (findings: unknown[]) => ({ verdict: 'comment', summary: 's', score: 80, findings });
const logger = () => ({ info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() });

function build(store: MemoryStore, provider: ScriptedProvider | (() => Promise<LLMProvider>)) {
  const log = logger();
  const llm = typeof provider === 'function' ? provider : async () => provider;
  return { log, executor: new EvalRunExecutor({ store, llm, logger: log }) };
}

describe('EvalRunExecutor (AC-22 to AC-24, AC-28 to AC-30, AC-37, AC-50)', () => {
  it('sends the same requests after the case, prompt and skill changed (AC-22)', async () => {
    const cases = [caseOf('a'), caseOf('b')];
    const control = new ScriptedProvider();
    await build(new MemoryStore(snapshotOf(cases)), control).executor.execute('run-1');

    const store = new MemoryStore(snapshotOf(cases));
    const edited = new ScriptedProvider(() => {
      store.live.config.system_prompt = 'CHANGED';
      Object.assign(store.live.config.skills[0] ?? {}, { body: 'CHANGED' });
      Object.assign(store.live.cases[1] ?? {}, { input_diff: block('zzz') });
      Object.assign(store.live.cases[1]?.input_meta ?? {}, { title: 'CHANGED' });
      return review([]);
    });
    await build(store, edited).executor.execute('run-1');

    expect(edited.requests.map((r) => r.messages)).toEqual(control.requests.map((r) => r.messages));
    expect(edited.requests.map((r) => r.model)).toEqual(control.requests.map((r) => r.model));
    expect(store.saved.map((r) => r.case_id).sort()).toEqual(['case-a', 'case-b']);
  });

  it('puts only the prompt, skills, diff, title, description and fixed instructions into the messages (AC-24)', async () => {
    const provider = new ScriptedProvider();
    await build(new MemoryStore(snapshotOf([caseOf('a')])), provider).executor.execute('run-1');
    const [system, user] = (provider.requests[0]?.messages ?? []).map((m) => m.content);
    expect(system).toContain('You are the reviewer.');
    for (const text of [
      'Never concatenate SQL.',
      'Body of a',
      'Title of a',
      '## Diff to review',
      '+++ b/a.ts',
    ]) {
      expect(`${system}\n${user}`).toContain(text);
    }
    for (const heading of ['## Repo skeleton', '## Callers', '## Intent', '## Project context']) {
      expect(user).not.toContain(heading);
    }
    expect(user).not.toMatch(/pull request #\d|pr-author|author:/i);
  });

  it('makes calls = cases x trials and at most 3 in flight (AC-37, NFR-3)', async () => {
    const cases = ['a', 'b', 'c', 'd', 'e'].map((n) => caseOf(n));
    const provider = new ScriptedProvider();
    const store = new MemoryStore(snapshotOf(cases, 2));
    const { log, executor } = build(store, provider);
    await executor.execute('run-1');

    expect(provider.requests).toHaveLength(10);
    expect(provider.maxInFlight).toBeLessThanOrEqual(3);
    expect(provider.maxInFlight).toBeGreaterThan(1);
    // trial-major order: trial 1 of every case comes before trial 2
    expect(store.saved.slice(0, 5).every((r) => r.trial === 1)).toBe(true);
    expect(store.finished).toHaveLength(1);
    expect(store.finished[0]).toMatchObject({ status: 'done', error: null, costComplete: true, tokensIn: 100 });
    expect(store.finished[0]?.costUsd).toBeCloseTo(0.1);
    expect(log.info).toHaveBeenCalledTimes(1);
    expect(log.info.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({ run_id: 'run-1', status: 'done', calls_answered: 10, calls_failed: 0 }),
    );
  });

  it('scores each trial and labels the kept findings', async () => {
    const provider = new ScriptedProvider(() => review([finding('a.ts')]));
    const store = new MemoryStore(snapshotOf([caseOf('a'), caseOf('b', 'must_not_flag')]));
    await build(store, provider).executor.execute('run-1');
    const byCase = Object.fromEntries(store.saved.map((r) => [r.case_id, r]));
    expect(byCase['case-a']).toMatchObject({ status: 'answered', pass: true });
    expect(byCase['case-a']?.kept[0]?.label).toBe('match');
    expect(byCase['case-b']).toMatchObject({ pass: true, kept: [], dropped: [expect.anything()] });
    expect(store.finished[0]).toMatchObject({ status: 'done', casesPassed: 2, invalidCitations: 1 });
  });

  it('stores a failing trial as an error with a redacted one-line reason and goes on (AC-29)', async () => {
    const secret = 'sk-abcdefghijklmnopqrstuvwx1234';
    const provider = new ScriptedProvider((req) => {
      if (req.messages[1]?.content.includes('Title of a')) throw new Error(`provider said no\nkey ${secret}`);
      return review([]);
    });
    const store = new MemoryStore(snapshotOf([caseOf('a'), caseOf('b'), caseOf('c')]));
    const { log, executor } = build(store, provider);
    await executor.execute('run-1');

    const failed = store.saved.filter((r) => r.status === 'error');
    expect(failed).toHaveLength(1);
    expect(failed[0]?.error).toBe('provider said no key [REDACTED]');
    expect(failed[0]?.pass).toBeNull();
    expect(store.saved.filter((r) => r.status === 'answered')).toHaveLength(2);
    expect(store.finished[0]).toMatchObject({ status: 'partial', error: null, costComplete: false });
    expect(log.info.mock.calls[0]?.[0]).toEqual(expect.objectContaining({ status: 'partial', calls_failed: 1 }));
  });

  it('ends as failed when no trial is answered (AC-28)', async () => {
    const provider = new ScriptedProvider(() => {
      throw new Error('down');
    });
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    await build(store, provider).executor.execute('run-1');
    expect(store.finished[0]).toMatchObject({ status: 'failed', error: 'down', recall: null, casesPassed: 0 });
  });

  it('ends as failed without a model call when the provider is missing (AC-30)', async () => {
    const provider = new ScriptedProvider();
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    const { executor } = build(store, async () => {
      throw new Error('OPENAI_API_KEY is not set');
    });
    await executor.execute('run-1');
    expect(provider.requests).toHaveLength(0);
    expect(store.saved).toHaveLength(0);
    expect(store.finished).toHaveLength(1);
    expect(store.finished[0]).toMatchObject({
      status: 'failed',
      error: 'OPENAI_API_KEY is not set',
      costUsd: null,
      costComplete: true,
      tokensIn: 0,
    });
  });

  it('starts no trial after the run is deleted and writes no end state (AC-50)', async () => {
    const store = new MemoryStore(snapshotOf(['a', 'b', 'c', 'd', 'e', 'f'].map((n) => caseOf(n))));
    const provider = new ScriptedProvider(() => {
      store.active = false;
      return review([]);
    });
    const { log, executor } = build(store, provider);
    await executor.execute('run-1');
    // the first three were already in flight; none starts after them
    expect(provider.requests.length).toBeLessThanOrEqual(3);
    expect(store.saved).toHaveLength(0);
    expect(store.finished).toHaveLength(0);
    expect(log.error).not.toHaveBeenCalled();
    expect(log.info).not.toHaveBeenCalled();
  });

  it('ends as failed, not running, when storage throws', async () => {
    const store = new MemoryStore(snapshotOf(['a', 'b', 'c', 'd'].map((n) => caseOf(n))));
    store.failSaveWith = new Error('connection lost');
    const provider = new ScriptedProvider();
    await build(store, provider).executor.execute('run-1');
    expect(store.finished).toHaveLength(1);
    expect(store.finished[0]).toMatchObject({ status: 'failed', error: 'connection lost' });
    expect(provider.requests.length).toBeLessThanOrEqual(3);
  });

  it('marks the cost incomplete when an answered call reports none (D-P11)', async () => {
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    const provider = new ScriptedProvider();
    provider.completeStructured = async <T,>(req: StructuredRequest<T>) => ({
      data: review([]) as T,
      model: req.model,
      tokensIn: 1,
      tokensOut: 1,
      costUsd: null,
      raw: '{}',
    });
    await build(store, provider).executor.execute('run-1');
    expect(store.finished[0]).toMatchObject({ status: 'done', costUsd: null, costComplete: false });
  });

  it('counts the paid call of a trial whose result was not stored (storage error)', async () => {
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    store.failSaveWith = new Error('connection lost');
    await build(store, new ScriptedProvider()).executor.execute('run-1');
    expect(store.finished[0]).toMatchObject({ status: 'failed', tokensIn: 10, tokensOut: 5, costComplete: false });
    expect(store.finished[0]?.costUsd).toBeCloseTo(0.01);
    expect(store.finished[0]).toMatchObject({ findingsKept: 0, recall: null });
  });

  it('finishes the run as failed when the snapshot cannot be read', async () => {
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    store.failSnapshotWith = new Error('db down sk-abcdefghijklmnopqrstuvwx1234');
    const provider = new ScriptedProvider();
    const { log, executor } = build(store, provider);
    await executor.execute('run-1');
    expect(provider.requests).toHaveLength(0);
    expect(store.finished).toHaveLength(1);
    expect(store.finished[0]).toMatchObject({
      status: 'failed',
      error: 'db down [REDACTED]',
      costUsd: null,
      costComplete: true,
      recall: null,
    });
    // NFR-5: one end-of-run record with what is known, and no error text.
    expect(log.info).toHaveBeenCalledTimes(1);
    const [record, message] = log.info.mock.calls[0] ?? [];
    expect(message).toBe('eval: run finished');
    expect(record).toEqual({
      run_id: 'run-1',
      agent_id: '',
      status: 'failed',
      calls_answered: 0,
      calls_failed: 0,
      trials_finished: 0,
      trials_total: 0,
      cases_passed: 0,
      cases_total: 0,
      duration_ms: expect.any(Number),
      tokens_in: 0,
      tokens_out: 0,
      cost_usd: null,
      cost_complete: true,
    });
  });
});

describe('EvalRunExecutor stored text and finishRun retry', () => {
  const NUL = String.fromCharCode(0);
  const LONE = String.fromCharCode(0xd800);

  it('removes NUL and lone surrogates from kept, dropped and error before storing', async () => {
    const dirty = { ...finding('a.ts'), title: `Ti${NUL}tle${LONE}`, rationale: `ra${NUL}t` };
    const provider = new ScriptedProvider((req) => {
      if (req.messages[1]?.content.includes('Title of b')) throw new Error(`bad${NUL}${LONE} end`);
      return review([dirty, { ...finding('zzz.ts'), title: `d${NUL}rop` }]);
    });
    const store = new MemoryStore(snapshotOf([caseOf('a'), caseOf('b')]));
    await build(store, provider).executor.execute('run-1');
    const text = JSON.stringify(store.saved);
    expect(text).not.toContain('\\u0000');
    expect(text).not.toContain('\\ud800');
    expect(store.saved.find((r) => r.case_id === 'case-a')?.kept[0]?.finding.title).toBe('Title');
    expect(store.saved.find((r) => r.case_id === 'case-b')?.error).toBe('bad end');
    expect(store.finished[0]?.status).not.toBe('failed');
  });

  it('retries finishRun once: the first call throws, the second ends the run with its real status', async () => {
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    let calls = 0;
    const original = store.finishRun.bind(store);
    store.finishRun = async (id, finish) => {
      if (++calls === 1) throw new Error('connection reset');
      return original(id, finish);
    };
    const { log, executor } = build(store, new ScriptedProvider());
    await expect(executor.execute('run-1')).resolves.toBeUndefined();
    expect(calls).toBe(2);
    expect(store.finished).toHaveLength(1);
    expect(store.finished[0]).toMatchObject({ status: 'done', error: null });
    expect(log.error).not.toHaveBeenCalled();
    expect(log.info).toHaveBeenCalledTimes(1);
  });

  it('logs one error and does not reject when finishRun throws twice', async () => {
    const store = new MemoryStore(snapshotOf([caseOf('a')]));
    let calls = 0;
    store.finishRun = async () => {
      calls++;
      throw new Error('db down');
    };
    const { log, executor } = build(store, new ScriptedProvider());
    await expect(executor.execute('run-1')).resolves.toBeUndefined();
    expect(calls).toBe(2);
    expect(log.error).toHaveBeenCalledTimes(1);
    expect(log.info).not.toHaveBeenCalled();
  });
});
