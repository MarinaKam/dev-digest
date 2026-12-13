import { describe, expect, it } from 'vitest';
import type { EvalExpectation, Finding } from '@devdigest/shared';
import {
  caseOutcome,
  labelFinding,
  overlaps,
  runMetrics,
  runStatus,
  scoreTrial,
  type ScoredTrial,
} from '../src/modules/eval/scoring.js';

const range = (file: string, start: number, end: number) => ({ file, start, end });
const finding = (file: string, start_line: number, end_line: number): Finding => ({
  id: 'f',
  severity: 'warning',
  category: 'bug',
  title: 't',
  file,
  start_line,
  end_line,
  rationale: 'r',
  confidence: 0.5,
});
const mustFind = (start: number | null = 10, end: number | null = 20): EvalExpectation => ({
  type: 'must_find',
  file: 'a.ts',
  start_line: start,
  end_line: end,
});
const zone = (start: number | null = 10, end: number | null = 20): EvalExpectation => ({
  type: 'must_not_flag',
  file: 'a.ts',
  start_line: start,
  end_line: end,
});

describe('overlaps (AC-32)', () => {
  const expected = range('a.ts', 10, 20);
  it('inside', () => expect(overlaps(range('a.ts', 12, 14), expected)).toBe(true));
  it('partial', () => expect(overlaps(range('a.ts', 5, 12), expected)).toBe(true));
  it('one shared line, both ends included', () => {
    expect(overlaps(range('a.ts', 20, 30), expected)).toBe(true);
    expect(overlaps(range('a.ts', 1, 10), expected)).toBe(true);
  });
  it('neighbouring lines do not match', () => {
    expect(overlaps(range('a.ts', 21, 30), expected)).toBe(false);
    expect(overlaps(range('a.ts', 1, 9), expected)).toBe(false);
  });
  it('other file does not match, a.ts is not a.tsx', () => {
    expect(overlaps(range('b.ts', 10, 20), expected)).toBe(false);
    expect(overlaps(range('a.tsx', 10, 20), expected)).toBe(false);
  });
  it('reversed bounds are read as a range', () => {
    expect(overlaps(range('a.ts', 20, 12), expected)).toBe(true);
    expect(overlaps(range('a.ts', 30, 21), expected)).toBe(false);
  });
  it('does not loop over a huge range', () => {
    expect(overlaps(range('a.ts', 1, Number.MAX_SAFE_INTEGER), expected)).toBe(true);
  });
});

describe('labelFinding and scoreTrial (AC-33, AC-39)', () => {
  it('must_find: overlap is a match, the rest is unlabelled', () => {
    expect(labelFinding(finding('a.ts', 15, 15), mustFind())).toBe('match');
    expect(labelFinding(finding('a.ts', 30, 31), mustFind())).toBe('unlabelled');
  });
  it('must_not_flag: overlap is in_zone, outside the zone is unlabelled', () => {
    expect(labelFinding(finding('a.ts', 15, 15), zone())).toBe('in_zone');
    expect(labelFinding(finding('a.ts', 30, 31), zone())).toBe('unlabelled');
    expect(labelFinding(finding('b.ts', 15, 15), zone())).toBe('unlabelled');
  });
  it('whole-file zone: any finding in the file is in_zone', () => {
    expect(labelFinding(finding('a.ts', 999, 1000), zone(null, null))).toBe('in_zone');
    expect(labelFinding(finding('b.ts', 1, 2), zone(null, null))).toBe('unlabelled');
  });
  it('must_find passes with one match whatever else came', () => {
    expect(scoreTrial(['unlabelled', 'match', 'unlabelled'], mustFind())).toBe(true);
    expect(scoreTrial(['unlabelled'], mustFind())).toBe(false);
    expect(scoreTrial([], mustFind())).toBe(false);
  });
  it('must_not_flag passes with no finding in the zone', () => {
    expect(scoreTrial([], zone())).toBe(true);
    expect(scoreTrial(['unlabelled'], zone())).toBe(true);
    expect(scoreTrial(['unlabelled', 'in_zone'], zone())).toBe(false);
    expect(scoreTrial(['in_zone'], zone(null, null))).toBe(false);
  });
});

describe('caseOutcome (AC-34)', () => {
  const ok = { status: 'answered', pass: true } as const;
  const bad = { status: 'answered', pass: false } as const;
  const err = { status: 'error', pass: null } as const;
  it('passes only when every trial answered and passed', () => {
    expect(caseOutcome([ok, ok, ok])).toBe('passed');
  });
  it('2 of 3 passed is failed', () => expect(caseOutcome([ok, ok, bad])).toBe('failed'));
  it('an error trial without a failed one is error', () => {
    expect(caseOutcome([ok, err])).toBe('error');
  });
  it('a failed trial wins over an error trial', () => expect(caseOutcome([bad, err])).toBe('failed'));
  it('no trial is error', () => expect(caseOutcome([])).toBe('error'));
});

describe('runStatus (AC-28)', () => {
  it('all answered is done', () => expect(runStatus(6, 6)).toBe('done'));
  it('some answered is partial', () => expect(runStatus(2, 6)).toBe('partial'));
  it('none answered is failed', () => expect(runStatus(0, 6)).toBe('failed'));
});

describe('runMetrics (AC-35, AC-36)', () => {
  const trial = (p: Partial<ScoredTrial> & Pick<ScoredTrial, 'caseId' | 'type'>): ScoredTrial => ({
    trial: 1,
    status: 'answered',
    pass: false,
    labels: [],
    dropped: 0,
    ...p,
  });
  it('gives the worked example of the spec', () => {
    const m = runMetrics([
      trial({ caseId: 'A', type: 'must_find', pass: true, labels: ['match', 'match', 'unlabelled'] }),
      trial({ caseId: 'B', type: 'must_find', pass: false, labels: [], dropped: 1 }),
      trial({ caseId: 'C', type: 'must_not_flag', pass: false, labels: ['in_zone'] }),
    ]);
    expect(m.recall).toBe(1 / 2);
    expect(m.precision).toBe(2 / 4);
    expect(m.groundingPassRate).toBe(4 / 5);
    expect(m.invalidCitations).toBe(1);
    expect(m.findingsKept).toBe(4);
    expect(m.casesPassed).toBe(1);
  });
  it('every zero denominator gives null, invalid citations stay 0', () => {
    const m = runMetrics([]);
    expect(m).toMatchObject({ recall: null, precision: null, groundingPassRate: null, invalidCitations: 0, casesPassed: 0 });
    const silent = runMetrics([trial({ caseId: 'C', type: 'must_not_flag', pass: true })]);
    expect(silent.recall).toBeNull();
    expect(silent.precision).toBeNull();
    expect(silent.groundingPassRate).toBeNull();
    expect(silent.casesPassed).toBe(1);
  });
  it('error trials are in no count, several trials are pooled', () => {
    const m = runMetrics([
      trial({ caseId: 'A', type: 'must_find', pass: true, labels: ['match'] }),
      trial({ caseId: 'A', type: 'must_find', trial: 2, pass: false, labels: ['unlabelled'] }),
      trial({ caseId: 'A', type: 'must_find', trial: 3, status: 'error', pass: null }),
    ]);
    expect(m.recall).toBe(1 / 2);
    expect(m.precision).toBe(1 / 2);
    expect(m.casesPassed).toBe(0);
  });
});
