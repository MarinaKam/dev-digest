/**
 * Scoring of eval trials: line matching, labels, pass rules, run metrics and
 * run status. Pure: no model call, no storage ("Scoring" and "Metrics" of the spec).
 */
import type {
  EvalExpectation,
  EvalExpectationType,
  EvalFindingLabel,
  EvalOutcome,
  EvalRunStatus,
  Finding,
} from '@devdigest/shared';

export interface LineRange {
  file: string;
  start: number;
  end: number;
}

/** One trial as the metrics see it: labels of the kept findings, count of dropped ones. */
export interface ScoredTrial {
  caseId: string;
  trial: number;
  type: EvalExpectationType;
  status: 'answered' | 'error';
  pass: boolean | null;
  labels: EvalFindingLabel[];
  dropped: number;
}

export interface RunMetrics {
  recall: number | null;
  precision: number | null;
  groundingPassRate: number | null;
  findingsKept: number;
  invalidCitations: number;
  casesPassed: number;
}

/** Same file path (exact) and at least one shared line, both ends included (AC-32). */
export function overlaps(a: LineRange, b: LineRange): boolean {
  if (a.file !== b.file) return false;
  const aLow = Math.min(a.start, a.end);
  const aHigh = Math.max(a.start, a.end);
  const bLow = Math.min(b.start, b.end);
  const bHigh = Math.max(b.start, b.end);
  return aLow <= bHigh && bLow <= aHigh;
}

/** The expected place; no lines means the whole file. */
function expectedRange(expectation: EvalExpectation): LineRange {
  const { file, start_line, end_line } = expectation;
  if (start_line === null || end_line === null) {
    return { file, start: Number.NEGATIVE_INFINITY, end: Number.POSITIVE_INFINITY };
  }
  return { file, start: start_line, end: end_line };
}

/** Label a kept finding against the expectation of its case (AC-39). */
export function labelFinding(
  finding: Pick<Finding, 'file' | 'start_line' | 'end_line'>,
  expectation: EvalExpectation,
): EvalFindingLabel {
  const hit = overlaps(
    { file: finding.file, start: finding.start_line, end: finding.end_line },
    expectedRange(expectation),
  );
  if (!hit) return 'unlabelled';
  return expectation.type === 'must_find' ? 'match' : 'in_zone';
}

/** Pass rule of one answered trial (AC-33). */
export function scoreTrial(labels: EvalFindingLabel[], expectation: EvalExpectation): boolean {
  return expectation.type === 'must_find'
    ? labels.includes('match')
    : !labels.includes('in_zone');
}

/** Outcome of a case over its trials (AC-34): `error` only when none failed. */
export function caseOutcome(trials: Pick<ScoredTrial, 'status' | 'pass'>[]): EvalOutcome {
  if (trials.length === 0) return 'error';
  if (trials.some((t) => t.status === 'answered' && t.pass === false)) return 'failed';
  if (trials.some((t) => t.status === 'error' || t.pass === null)) return 'error';
  return 'passed';
}

const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);

/** Metrics over all answered trials together; a zero denominator gives null (AC-35, AC-36). */
export function runMetrics(trials: ScoredTrial[]): RunMetrics {
  const answered = trials.filter((t) => t.status === 'answered');
  const mustFind = answered.filter((t) => t.type === 'must_find');
  const kept = answered.reduce((n, t) => n + t.labels.length, 0);
  const dropped = answered.reduce((n, t) => n + t.dropped, 0);
  const matches = answered.reduce(
    (n, t) => n + (t.type === 'must_find' ? t.labels.filter((l) => l === 'match').length : 0),
    0,
  );

  const byCase = new Map<string, ScoredTrial[]>();
  for (const t of trials) byCase.set(t.caseId, [...(byCase.get(t.caseId) ?? []), t]);
  let casesPassed = 0;
  for (const group of byCase.values()) if (caseOutcome(group) === 'passed') casesPassed++;

  return {
    recall: ratio(mustFind.filter((t) => t.labels.includes('match')).length, mustFind.length),
    precision: ratio(matches, kept),
    groundingPassRate: ratio(kept, kept + dropped),
    findingsKept: kept,
    invalidCitations: dropped,
    casesPassed,
  };
}

/** Status of a run whose trials have all finished (AC-28). */
export function runStatus(answered: number, total: number): EvalRunStatus {
  if (answered <= 0) return 'failed';
  return answered >= total ? 'done' : 'partial';
}
