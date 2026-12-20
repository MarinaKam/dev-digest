import { describe, expect, it } from 'vitest';
import { groundFindings, parseUnifiedDiff } from '@devdigest/reviewer-core';
import type { EvalCaseInput, Finding } from '@devdigest/shared';
import { EVAL_BODY_MAX, EVAL_NAME_MAX, EVAL_TITLE_MAX } from '@devdigest/shared';
import {
  coveredLines,
  draftCase,
  endOfRunLog,
  isContentChange,
  chooseOutcome,
  lastOutcome,
  mapPool,
  sliceFile,
  stripUnstorable,
  sumCost,
  validateCase,
} from '../src/modules/eval/helpers.js';
import { EVAL_DIFF_FILES_MAX } from '../src/modules/eval/constants.js';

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
    expect(o).toEqual({ source: 'run', run_id: 'r1', outcome: 'failed', trials: 3, trials_passed: 2, matched: 2, outdated: false });
  });
  it('marks a case changed after the run as outdated', () => {
    expect(lastOutcome({ id: 'r1', datasetVersion: 3 }, 4, [t(true, 'in_zone')])?.outdated).toBe(true);
  });
  it('is error for an error trial and null without results', () => {
    expect(lastOutcome({ id: 'r', datasetVersion: 1 }, 1, [t(true, 'match'), t(null, 'match', 'error')])?.outcome).toBe('error');
    expect(lastOutcome({ id: 'r', datasetVersion: 1 }, 1, [])).toBeNull();
  });
});

describe('chooseOutcome (AC-13, AC-58)', () => {
  const answered = (caseId: string, pass: boolean) => ({
    case_id: caseId, trial: 1, status: 'answered' as const, error: null, pass, kept: [], dropped: [],
    duration_ms: 1, tokens_in: 0, tokens_out: 0, cost_usd: null,
  });
  const run = (startedAt: string, datasetVersion = 3) => ({ id: 'run-1', datasetVersion, startedAt: new Date(startedAt) });
  const saved = (startedAt: string, pass: boolean, contentVersion = 3) => ({
    started_at: startedAt, agent_version: 1, model: 'm', content_version: contentVersion, result: answered('c1', pass),
  });
  const record = (lastTrial: ReturnType<typeof saved> | null, contentVersion = 3) => ({ id: 'c1', contentVersion, lastTrial });

  it('is null without a run result and without a saved test run', () => {
    expect(chooseOutcome(record(null), null)).toBeNull();
    expect(chooseOutcome(record(null), { run: run('2026-01-01T00:00:00Z'), results: [answered('other', true)] })).toBeNull();
  });
  it('reads the saved test run alone as source trial with no run id', () => {
    expect(chooseOutcome(record(saved('2026-01-01T00:00:00Z', true)), null)).toEqual({
      source: 'trial', run_id: null, outcome: 'passed', trials: 1, trials_passed: 1, matched: 0, outdated: false,
    });
  });
  it('takes the later start: a newer run beats an older test run and the reverse', () => {
    const scored = { run: run('2026-01-02T00:00:00Z'), results: [answered('c1', false)] };
    expect(chooseOutcome(record(saved('2026-01-01T00:00:00Z', true)), scored)).toMatchObject({ source: 'run', run_id: 'run-1', outcome: 'failed' });
    expect(chooseOutcome(record(saved('2026-01-03T00:00:00Z', true)), scored)).toMatchObject({ source: 'trial', run_id: null, outcome: 'passed' });
  });
  it('falls back to the run when the test run is older, and to the test run when the run lacks the case', () => {
    const lacking = { run: run('2026-01-05T00:00:00Z'), results: [answered('other', true)] };
    expect(chooseOutcome(record(saved('2026-01-01T00:00:00Z', true)), lacking)).toMatchObject({ source: 'trial' });
  });
  it('marks a test run outdated only when the content version rose after it', () => {
    expect(chooseOutcome(record(saved('2026-01-01T00:00:00Z', true, 3), 3), null)?.outdated).toBe(false);
    expect(chooseOutcome(record(saved('2026-01-01T00:00:00Z', true, 3), 4), null)?.outdated).toBe(true);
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

describe('validateCase bounds the work of the gate (declared hunk ranges)', () => {
  const head = (path: string) => `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n`;
  const withDiff = (input_diff: string, file = 'a.ts'): EvalCaseInput => ({
    name: 'c',
    input_diff,
    input_meta: { title: 'T', body: 'B' },
    expectation: { type: 'must_not_flag', file, start_line: null, end_line: null },
  });
  const fieldOf = (input_diff: string, file = 'a.ts') => {
    const r = validateCase(withDiff(input_diff, file));
    return r.ok ? null : r.field;
  };

  it('refuses a huge declared range without a body line', () => {
    expect(fieldOf(head('a.ts') + '@@ -0,0 +1,9999999999 @@')).toBe('input_diff');
  });
  it('refuses it in a second file that is not the expected one', () => {
    const diff = block('a.ts') + head('b.ts') + '@@ -0,0 +1,9999999999 @@';
    expect(fieldOf(diff, 'a.ts')).toBe('input_diff');
  });
  it('refuses deletions only with a huge new count', () => {
    expect(fieldOf(head('a.ts') + '@@ -1,2 +1,9999999999 @@\n-a\n-b')).toBe('input_diff');
  });
  it('refuses a header followed directly by another header', () => {
    const diff = head('a.ts') + '@@ -0,0 +1,9999999999 @@\n@@ -5,1 +5,1 @@\n x\n';
    expect(fieldOf(diff)).toBe('input_diff');
  });
  it('refuses numbers near 2^53 and a 400-digit number', () => {
    expect(fieldOf(head('a.ts') + '@@ -1,1 +9007199254740990,5 @@\n x\n')).toBe('input_diff');
    expect(fieldOf(head('a.ts') + '@@ -9007199254740990,5 +1,1 @@\n x\n')).toBe('input_diff');
    expect(fieldOf(head('a.ts') + `@@ -1,1 +1,${'9'.repeat(400)} @@\n x\n`)).toBe('input_diff');
  });
  it('refuses several hunks of 100000 lines without a body', () => {
    const diff = head('a.ts') + '@@ -0,0 +1,100000 @@\n'.repeat(4) + '@@ -0,0 +1,100000 @@';
    expect(fieldOf(diff)).toBe('input_diff');
  });
  it('keeps a pure deletion hunk, a header without counts and a lost blank last context line', () => {
    expect(fieldOf(head('a.ts') + '@@ -5,2 +5,0 @@\n-a\n-b\n')).toBeNull();
    expect(fieldOf(head('a.ts') + '@@ -1 +1 @@\n-a\n+b\n')).toBeNull();
    expect(fieldOf(head('a.ts') + '@@ -1,4 +1,4 @@\n a\n+b\n c\n')).toBeNull();
  });

  it('generative: an accepted diff does bounded work and grounds', () => {
    let seed = 12345;
    const rnd = (n: number) => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed % n;
    };
    const bodyLine = () => [' ctx', '+add', '-del', '', 'junk'][rnd(5)] as string;
    let accepted = 0;
    for (let i = 0; i < 400; i++) {
      let text = '';
      for (let f = 0; f <= rnd(3); f++) {
        const path = `f${f}.ts`;
        text += rnd(5) === 0 ? `--- a/${path}\n+++ b/${path}\n` : head(path);
        for (let h = 0; h <= rnd(3); h++) {
          const counts = rnd(3) === 0 ? '' : `,${[0, 1, 3, 50, 5000][rnd(5)]}`;
          text += `@@ -${rnd(20)}${rnd(2) ? '' : `,${rnd(6)}`} +${rnd(20)}${counts} @@\n`;
          for (let l = rnd(5); l > 0; l--) text += `${bodyLine()}\n`;
        }
      }
      const r = validateCase(withDiff(text, 'f0.ts'));
      if (!r.ok) continue;
      accepted++;
      const parsed = parseUnifiedDiff(text);
      const work = parsed.files.reduce(
        (sum, f) => sum + f.hunks.reduce((s, h) => s + (h.newLineNumbers.length || Math.max(h.newLines, 1)), 0),
        0,
      );
      expect(work).toBeLessThanOrEqual(text.length);
      expect(() => groundFindings([], parsed)).not.toThrow();
    }
    expect(accepted).toBeGreaterThan(20);
  });
});

describe('validateCase bounds the fan-out of the engine', () => {
  const caseOf = (input_diff: string, file = 'a.ts'): EvalCaseInput => ({
    name: 'c',
    input_diff,
    input_meta: { title: 'T', body: 'B' },
    expectation: { type: 'must_not_flag', file, start_line: null, end_line: null },
  });
  const fieldOf = (c: EvalCaseInput) => {
    const r = validateCase(c);
    return r.ok ? null : r.field;
  };

  it('refuses two file blocks with the same path', () => {
    expect(fieldOf(caseOf(block('a.ts') + block('a.ts')))).toBe('input_diff');
  });
  it('accepts EVAL_DIFF_FILES_MAX files and refuses one more', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => block(`f${i}.ts`)).join('');
    expect(fieldOf(caseOf(many(EVAL_DIFF_FILES_MAX), 'f0.ts'))).toBeNull();
    expect(fieldOf(caseOf(many(EVAL_DIFF_FILES_MAX + 1), 'f0.ts'))).toBe('input_diff');
  });
  it('invariant: files x text length stays bounded for every accepted diff, whatever the paths', () => {
    const paths = Array.from({ length: 300 }, (_, i) => 'a'.repeat(i + 1));
    const text = paths.map((p) => block(p)).join('');
    const r = validateCase(caseOf(text, 'a'));
    if (r.ok) expect(parseUnifiedDiff(text).files.length * text.length).toBeLessThanOrEqual(EVAL_DIFF_FILES_MAX * text.length);
    else expect(r.field).toBe('input_diff');
  });
});

describe('unstorable text (U+0000, lone surrogates)', () => {
  const NUL = String.fromCharCode(0);
  const LONE = String.fromCharCode(0xd800);
  const ok = baseCase();
  const fieldOf = (c: EvalCaseInput) => {
    const r = validateCase(c);
    return r.ok ? null : r.field;
  };

  it('stripUnstorable removes NUL and lone surrogates at every depth and keeps the rest', () => {
    const value = { a: `x${NUL}y${LONE}z`, b: [`p${NUL}`, { c: `q${LONE}` }], n: 3, f: null, ok: 'caf\u00e9 \ud83d\ude00' };
    expect(stripUnstorable(value)).toEqual({ a: 'xyz', b: ['p', { c: 'q' }], n: 3, f: null, ok: 'caf\u00e9 \ud83d\ude00' });
  });
  it('refuses NUL and a lone surrogate in each text field, naming the field', () => {
    for (const bad of [NUL, LONE]) {
      expect(fieldOf({ ...ok, input_diff: ok.input_diff + bad })).toBe('input_diff');
      expect(fieldOf({ ...ok, name: `n${bad}` })).toBe('name');
      expect(fieldOf({ ...ok, notes: `n${bad}` })).toBe('notes');
      expect(fieldOf({ ...ok, input_meta: { title: `t${bad}`, body: 'B' } })).toBe('input_meta');
      expect(fieldOf({ ...ok, input_meta: { title: 'T', body: `b${bad}` } })).toBe('input_meta');
      expect(fieldOf({ ...ok, input_meta: { title: 'T', body: 'B', head_sha: `h${bad}` } })).toBe('input_meta');
      expect(fieldOf(baseCase({ title: `t${bad}` }))).toBe('title');
    }
  });
  it('refuses a file name with NUL', () => {
    expect(fieldOf(baseCase({ file: `a.ts${NUL}` }))).not.toBeNull();
  });
});

describe('draftCase cuts the finding title of the expectation', () => {
  it('to EVAL_TITLE_MAX', () => {
    const finding = {
      id: 'f', severity: 'critical', category: 'security', title: 'x'.repeat(EVAL_TITLE_MAX + 40),
      file: 'a.ts', start_line: 1, end_line: 2,
    } as const;
    const d = draftCase({ type: 'must_find', finding, diff: 'D', meta: { title: 'T', body: 'B' } });
    expect(d.expectation.title?.length).toBe(EVAL_TITLE_MAX);
  });
});

describe('draftCase cuts through an emoji', () => {
  const emoji = String.fromCodePoint(0x1f600);
  const across = (limit: number) => 'x'.repeat(limit - 1) + emoji;
  it('leaves a draft that validateCase accepts, for title, body and finding title', () => {
    const finding = {
      id: 'f', severity: 'critical', category: 'security', title: across(EVAL_TITLE_MAX),
      file: 'a.ts', start_line: 2, end_line: 2,
    } as const;
    const d = draftCase({
      type: 'must_find',
      finding,
      diff: block('a.ts'),
      meta: { title: across(EVAL_TITLE_MAX), body: across(EVAL_BODY_MAX) },
    });
    expect(d.input_meta.title.length).toBe(EVAL_TITLE_MAX - 1);
    expect(d.input_meta.body.length).toBe(EVAL_BODY_MAX - 1);
    expect(d.expectation.title?.length).toBe(EVAL_TITLE_MAX - 1);
    expect(validateCase(d).ok).toBe(true);
  });
});
