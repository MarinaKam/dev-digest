import { describe, it, expect } from 'vitest';
import type { EvalCaseInput, EvalTrialResult } from '@devdigest/shared';
import { EvalTrialStore } from '../src/modules/eval/trial-store.js';
import {
  EVAL_TRIAL_KEEP_FINISHED,
  EVAL_TRIAL_MAX_RUNNING,
  EVAL_TRIAL_TTL_MS,
} from '../src/modules/eval/constants.js';

const input: EvalCaseInput = {
  name: 'c',
  input_diff: 'diff',
  input_meta: { title: 't', body: '', head_sha: null },
  expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 1, severity: null, category: null, title: null },
  source_finding_id: null,
  notes: null,
};
const result: EvalTrialResult = {
  case_id: 'x', trial: 1, status: 'answered', error: null, pass: true, kept: [], dropped: [],
  duration_ms: 1, tokens_in: 1, tokens_out: 1, cost_usd: null,
};

function must<T>(value: T | null | undefined): T {
  if (value === null || value === undefined) throw new Error('expected a value');
  return value;
}

function setup() {
  let now = 1_000_000;
  const store = new EvalTrialStore(() => now);
  const tryStart = (workspaceId = 'ws', agentId = 'ag') =>
    store.tryStart({ workspaceId, agentId, input, agentVersion: 1, model: 'm' });
  const start = (workspaceId = 'ws', agentId = 'ag') => must(tryStart(workspaceId, agentId));
  return { store, start, tryStart, advance: (ms: number) => (now += ms) };
}

describe('EvalTrialStore (AC-56, AC-60)', () => {
  it('starts running, then finishes with a result', () => {
    const { store, start } = setup();
    const e = start();
    expect(e).toMatchObject({ status: 'running', result: null });
    store.finish(e.id, result);
    expect(store.get('ws', e.id)).toMatchObject({ status: 'finished', result });
  });

  it('refuses the fourth running test run, and frees a slot when one ends', () => {
    const { store, start, tryStart } = setup();
    const running = Array.from({ length: EVAL_TRIAL_MAX_RUNNING }, () => start());
    expect(tryStart('other-ws', 'other-agent')).toBeNull();
    store.finish(must(running[0]).id, result);
    expect(tryStart()).not.toBeNull();
  });

  it('hides an entry from another workspace', () => {
    const { store, start } = setup();
    const e = start('ws-a');
    expect(store.get('ws-b', e.id)).toBeUndefined();
    expect(store.get('ws-a', e.id)).toBeDefined();
  });

  it('gives a usable entry only when it ended and agent and workspace match', () => {
    const { store, start } = setup();
    const e = start('ws', 'ag');
    expect(store.finishedFor('ws', 'ag', e.id)).toBeUndefined();
    store.finish(e.id, result);
    expect(store.finishedFor('ws', 'ag', e.id)).toBeDefined();
    expect(store.finishedFor('ws', 'other-agent', e.id)).toBeUndefined();
    expect(store.finishedFor('other-ws', 'ag', e.id)).toBeUndefined();
    expect(store.finishedFor('ws', 'ag', 'unknown')).toBeUndefined();
  });

  it('drops an ended entry after the TTL but never a running one', () => {
    const { store, start, advance } = setup();
    const done = start();
    const live = start();
    store.finish(done.id, result);
    advance(EVAL_TRIAL_TTL_MS - 1);
    expect(store.get('ws', done.id)).toBeDefined();
    advance(2);
    expect(store.get('ws', done.id)).toBeUndefined();
    expect(store.get('ws', live.id)).toBeDefined();
  });

  it('keeps at most the cap of ended entries, the oldest leaving first', () => {
    const { store, start, advance } = setup();
    const ids: string[] = [];
    for (let i = 0; i < EVAL_TRIAL_KEEP_FINISHED + 2; i++) {
      const e = start();
      advance(1);
      store.finish(e.id, result);
      ids.push(e.id);
    }
    expect(store.get('ws', must(ids[0]))).toBeUndefined();
    expect(store.get('ws', must(ids[1]))).toBeUndefined();
    expect(store.get('ws', must(ids[2]))).toBeDefined();
    expect(store.get('ws', must(ids.at(-1)))).toBeDefined();
  });
});
