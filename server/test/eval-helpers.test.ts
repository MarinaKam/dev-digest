import { describe, expect, it } from 'vitest';
import type { EvalCaseInput, Finding } from '@devdigest/shared';
import { EVAL_BODY_MAX, EVAL_NAME_MAX, EVAL_TITLE_MAX } from '@devdigest/shared';
import {
  coveredLines,
  draftCase,
  endOfRunLog,
  isContentChange,
  lastOutcome,
  mapPool,
  sliceFile,
  sumCost,
  validateCase,
} from '../src/modules/eval/helpers.js';

const block = (path: string, body = '@@ -1,2 +1,3 @@\n a\n+b\n c\n') =>
  `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n${body}`;
const DIFF = block('a.ts') + block('a.tsx', '@@ -5,1 +5,2 @@\n x\n+y\n');

const baseCase = (over: Partial<EvalCaseInput['expectation']> = {}): EvalCaseInput => ({
  name: 'my-case',
  input_diff: block('a.ts'),
  input_meta: { title: 'T', body: 'B' },
  expectation: { type: 'must_find', file: 'a.ts', start_line: 2, end_line: 2, ...over },
});

describe('sliceFile (D-P7, AC-5)', () => {
  it('keeps exactly the file, a.ts next to a.tsx gives one file', () => {
    const one = sliceFile(DIFF, 'a.ts');
    expect(one).toBe(block('a.ts'));
    expect(sliceFile(DIFF, 'a.tsx')).toBe(block('a.tsx', '@@ -5,1 +5,2 @@\n x\n+y\n'));
  });
  it('returns null when the file is not in the diff', () => {
    expect(sliceFile(DIFF, 'a')).toBeNull();
    expect(sliceFile(DIFF, 'b.ts')).toBeNull();
  });
});

describe('coveredLines (D-P8)', () => {
  it('lists the new-side lines of the hunk only', () => {
    expect(coveredLines(block('a.ts'), 'a.ts')).toEqual([1, 2, 3]);
  });
  it('drops the line after a final newline and covers nothing for newLines = 0', () => {
    expect(coveredLines(block('a.ts'), 'a.ts')).not.toContain(4);
    expect(coveredLines(block('a.ts', '@@ -1,2 +0,0 @@\n-a\n-b\n'), 'a.ts')).toEqual([]);
  });
});

describe('validateCase (AC-10, AC-9)', () => {
  const field = (c: EvalCaseInput) => {
    const r = validateCase(c);
    return r.ok ? null : r.field;
  };
  it('accepts a valid case and normalises it', () => {
    const r = validateCase({ ...baseCase(), name: '  my-case ' });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.case.name).toBe('my-case');
      expect(r.case.notes).toBeNull();
    }
  });
  it('refuses a diff that cannot be parsed', () => {
    expect(field({ ...baseCase(), input_diff: 'nothing here' })).toBe('input_diff');
  });
  it('refuses a file that is not in the diff', () => {
    expect(field(baseCase({ file: 'zzz.ts' }))).toBe('file');
  });
  it('refuses a range that touches no new-side line, also right after the last hunk', () => {
    expect(field(baseCase({ start_line: 50, end_line: 60 }))).toBe('start_line');
    expect(field(baseCase({ start_line: 4, end_line: 4 }))).toBe('start_line');
    expect(field(baseCase({ start_line: 3, end_line: 9 }))).toBeNull();
  });
  it('refuses start after end at end_line', () => {
    expect(field(baseCase({ start_line: 3, end_line: 2 }))).toBe('end_line');
  });
  it('allows null lines only for must_not_flag', () => {
    expect(field(baseCase({ type: 'must_find', start_line: null, end_line: null }))).toBe('start_line');
    expect(field(baseCase({ type: 'must_not_flag', start_line: null, end_line: null }))).toBeNull();
    expect(field(baseCase({ type: 'must_not_flag', start_line: 2, end_line: null }))).toBe('end_line');
  });
  it('refuses a headerless multi-file paste', () => {
    const paste = '--- a/x.ts\n+++ b/x.ts\n@@ -1,1 +1,2 @@\n a\n+b\n--- a/y.ts\n+++ b/y.ts\n@@ -1,1 +1,2 @@\n c\n+d\n';
    const r = validateCase({ ...baseCase({ file: 'y.ts', start_line: 2, end_line: 2 }), input_diff: paste });
    expect(r).toMatchObject({ ok: false, field: 'input_diff' });
  });
  it('refuses an empty name', () => {
    expect(field({ ...baseCase(), name: '   ' })).toBe('name');
  });
});

describe('draftCase (AC-2)', () => {
  const f: Finding = {
    id: 'f1',
    severity: 'critical',
    category: 'security',
    title: 'SQL injection in the Login handler!',
    file: 'a.ts',
    start_line: 9,
    end_line: 4,
    rationale: 'r',
    confidence: 0.9,
  };
  const meta = { title: 'T', body: 'B', head_sha: 'abc' };
  it('builds a must_find draft with the finding bounds', () => {
    const d = draftCase({ type: 'must_find', finding: f, diff: 'D', meta });
    expect(d.name).toBe('must-find-sql-injection-in-the-login-handler');
    expect(d.expectation).toMatchObject({ type: 'must_find', file: 'a.ts', start_line: 4, end_line: 9, severity: 'critical', category: 'security' });
    expect(d.source_finding_id).toBe('f1');
    expect(d.input_diff).toBe('D');
  });
  it('builds a no- draft for must_not_flag', () => {
    expect(draftCase({ type: 'must_not_flag', finding: f, diff: 'D', meta }).name).toMatch(/^no-sql-injection/);
  });
  it('keeps the name within the limit, with a fallback slug', () => {
    const long = draftCase({ type: 'must_find', finding: { ...f, title: 'word '.repeat(60) }, diff: 'D', meta });
    expect(long.name.length).toBeLessThanOrEqual(EVAL_NAME_MAX);
    expect(long.name.endsWith('-')).toBe(false);
    expect(draftCase({ type: 'no_x' as never, finding: { ...f, title: '!!!' }, diff: 'D', meta }).name).toMatch(/finding$/);
  });
  it('cuts the title and the body, not the diff', () => {
    const d = draftCase({
      type: 'must_find',
      finding: f,
      diff: 'D'.repeat(EVAL_BODY_MAX + 5),
      meta: { title: 'x'.repeat(EVAL_TITLE_MAX + 9), body: 'y'.repeat(EVAL_BODY_MAX + 9) },
    });
    expect(d.input_meta.title.length).toBe(EVAL_TITLE_MAX);
    expect(d.input_meta.body.length).toBe(EVAL_BODY_MAX);
    expect(d.input_diff.length).toBe(EVAL_BODY_MAX + 5);
  });
});

describe('isContentChange (AC-18, AC-19)', () => {
  const before = baseCase();
  const changed = (over: Partial<EvalCaseInput>) => ({ ...before, ...over });
  it('is true for each content field', () => {
    expect(isContentChange(before, changed({ input_diff: 'other' }))).toBe(true);
    expect(isContentChange(before, changed({ input_meta: { title: 'T2', body: 'B' } }))).toBe(true);
    expect(isContentChange(before, changed({ input_meta: { title: 'T', body: 'B2' } }))).toBe(true);
    expect(isContentChange(before, baseCase({ type: 'must_not_flag' }))).toBe(true);
    expect(isContentChange(before, baseCase({ file: 'b.ts' }))).toBe(true);
    expect(isContentChange(before, baseCase({ start_line: 1 }))).toBe(true);
    expect(isContentChange(before, baseCase({ end_line: 3 }))).toBe(true);
  });
  it('is false for the label fields and for no change', () => {
    expect(isContentChange(before, before)).toBe(false);
    expect(isContentChange(before, changed({ name: 'new', notes: 'n' }))).toBe(false);
    expect(isContentChange(before, baseCase({ severity: 'critical', category: 'bug', title: 'x' }))).toBe(false);
  });
});

describe('lastOutcome (AC-13)', () => {
  const t = (pass: boolean | null, label: 'match' | 'in_zone' | 'unlabelled', status: 'answered' | 'error' = 'answered') => ({
    status,
    pass,
    labels: [label],
  });
  it('counts trials, passed trials and matched findings', () => {
    const o = lastOutcome({ id: 'r1', datasetVersion: 3 }, 2, [t(true, 'match'), t(true, 'match'), t(false, 'unlabelled')]);
    expect(o).toEqual({ run_id: 'r1', outcome: 'failed', trials: 3, trials_passed: 2, matched: 2, outdated: false });
  });
  it('marks a case changed after the run as outdated', () => {
    expect(lastOutcome({ id: 'r1', datasetVersion: 3 }, 4, [t(true, 'in_zone')])?.outdated).toBe(true);
  });
  it('is error for an error trial and null without results', () => {
    expect(lastOutcome({ id: 'r', datasetVersion: 1 }, 1, [t(true, 'match'), t(null, 'match', 'error')])?.outcome).toBe('error');
    expect(lastOutcome({ id: 'r', datasetVersion: 1 }, 1, [])).toBeNull();
  });
});

describe('sumCost (D-P11)', () => {
  it('sums known costs and is complete', () => expect(sumCost([0.5, 0.25])).toEqual({ cost_usd: 0.75, cost_complete: true }));
  it('null with false when none is known', () => expect(sumCost([null])).toEqual({ cost_usd: null, cost_complete: false }));
  it('null with true without a model call', () => expect(sumCost([])).toEqual({ cost_usd: null, cost_complete: true }));
  it('a sum with an unknown trial is incomplete; 0 is a real cost', () => {
    expect(sumCost([0.5, null])).toEqual({ cost_usd: 0.5, cost_complete: false });
    expect(sumCost([0])).toEqual({ cost_usd: 0, cost_complete: true });
  });
});

describe('mapPool', () => {
  it('keeps the order and never runs more than the limit at once', async () => {
    let active = 0;
    let peak = 0;
    const out = await mapPool([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 5));
      active--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBe(3);
  });
});

describe('endOfRunLog (NFR-5)', () => {
  it('holds the exact record with the call counts', () => {
    const record = {
      id: 'r1', agentId: 'a1', agentName: 'n', agentVersion: 2, provider: 'openai', model: 'm',
      datasetVersion: 3, trials: 1, status: 'partial', error: null, startedAt: new Date(0),
      durationMs: 120, trialsFinished: 2, trialsTotal: 3, casesTotal: 3, recall: null, precision: null,
      groundingPassRate: null, findingsKept: 0, invalidCitations: 0, casesPassed: 1, tokensIn: 10,
      tokensOut: 5, costUsd: 0.5, costComplete: false,
    } as const;
    expect(endOfRunLog({ ...record }, { answered: 2, failed: 1 })).toEqual({
      run_id: 'r1', agent_id: 'a1', status: 'partial', calls_answered: 2, calls_failed: 1,
      trials_finished: 2, trials_total: 3, cases_passed: 1, cases_total: 3, duration_ms: 120,
      tokens_in: 10, tokens_out: 5, cost_usd: 0.5, cost_complete: false,
    });
  });
});
