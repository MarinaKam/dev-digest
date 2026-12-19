/**
 * Pure rules of the eval module: diff slicing, case validation and drafts,
 * dataset-version rule, cost sum, a bounded pool and the DTO mappers.
 */
import { parseUnifiedDiff } from '@devdigest/reviewer-core';
import type {
  EvalCase,
  EvalCaseTrial,
  EvalCaseInput,
  EvalExpectationType,
  EvalFindingLabel,
  EvalLastOutcome,
  EvalRunConfig,
  EvalRunDetail,
  EvalRunSummary,
  EvalSnapshotCase,
  EvalTrialResult,
  Finding,
} from '@devdigest/shared';
import { EVAL_BODY_MAX, EVAL_NAME_MAX, EVAL_TITLE_MAX } from '@devdigest/shared';
import { EVAL_DIFF_FILES_MAX } from './constants.js';
import { caseOutcome } from './scoring.js';
import type { CaseTrialEntry, EvalCaseRecord, EvalRunRecord, SavedCaseTrial } from './types.js';

// ---------------------------------------------------------------- diff

/**
 * The block of one file, matched by its exact parsed path (D-P7). `sliceDiff` of
 * reviewer-core matches by substring, so `a.ts` would also take `a.tsx`.
 */
export function sliceFile(raw: string, file: string): string | null {
  const blocks = raw.includes('diff --git') ? raw.split(/^(?=diff --git)/m) : [raw];
  for (const block of blocks) {
    if (!block.startsWith('diff --git') && blocks.length > 1) continue;
    if (parseUnifiedDiff(block).files.some((f) => f.path === file)) return block;
  }
  return null;
}

/** New-side lines a hunk of the file covers (D-P8), sorted, without duplicates. */
export function coveredLines(raw: string, file: string): number[] {
  const lines = new Set<number>();
  for (const parsed of parseUnifiedDiff(raw).files) {
    if (parsed.path !== file) continue;
    for (const hunk of parsed.hunks) {
      for (const n of hunk.newLineNumbers) {
        if (n >= hunk.newStart && n < hunk.newStart + hunk.newLines) lines.add(n);
      }
    }
  }
  return [...lines].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- unstorable text

/** U+0000 and unpaired surrogates: Postgres text and jsonb refuse both. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: U+0000 is the character to find
const UNSTORABLE = /[\u0000\p{Surrogate}]/u;
// biome-ignore lint/suspicious/noControlCharactersInRegex: U+0000 is the character to find
const UNSTORABLE_ALL = /[\u0000\p{Surrogate}]/gu;

/** A copy of the value with U+0000 and lone surrogates removed from every string, at any depth. */
export function stripUnstorable<T>(value: T): T {
  if (typeof value === 'string') return value.replace(UNSTORABLE_ALL, '') as T;
  if (Array.isArray(value)) return value.map((v) => stripUnstorable(v)) as T;
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, stripUnstorable(v)])) as T;
  }
  return value;
}

// ---------------------------------------------------------------- validation

export type CaseValidation =
  | { ok: true; case: EvalCaseInput }
  | { ok: false; field: string; message: string };

const refuse = (field: string, message: string): CaseValidation => ({ ok: false, field, message });

function checkLines(input: EvalCaseInput): CaseValidation | null {
  const { type, start_line: start, end_line: end } = input.expectation;
  if (start === null && end === null) {
    return type === 'must_find' ? refuse('start_line', 'a must_find case needs lines') : null;
  }
  if (start === null) return refuse('start_line', 'give both lines or none');
  if (end === null) return refuse('end_line', 'give both lines or none');
  if (start > end) return refuse('end_line', 'the end line is before the start line');
  const covered = coveredLines(input.input_diff, input.expectation.file);
  if (!covered.some((n) => n >= start && n <= end)) {
    return refuse('start_line', 'the lines touch no new-side line of the diff');
  }
  return null;
}

/**
 * A hunk the engine would expand from its declared range: grounding falls back
 * to `newStart..newStart + newLines` when a hunk has no body line, so a header
 * such as `+1,9999999999` would spin the process. A count that merely differs a
 * little from the body is fine; only an empty body with a declared count, or a
 * number too large to trust, is refused. Work of the gate is then bounded by
 * the text length for every file of the diff.
 */
function hasUnboundedHunk(files: ReturnType<typeof parseUnifiedDiff>['files']): boolean {
  return files.some((f) =>
    f.hunks.some(
      (h) =>
        !Number.isSafeInteger(h.newStart + h.newLines) ||
        !Number.isSafeInteger(h.oldStart + h.oldLines) ||
        (h.newLineNumbers.length === 0 && h.newLines > 0),
    ),
  );
}

/** The field of the first text that holds U+0000 or a lone surrogate, or null. */
function unstorableField(input: EvalCaseInput): string | null {
  const bad = (text: string | null | undefined): boolean => text != null && UNSTORABLE.test(text);
  const { input_meta: meta, expectation } = input;
  if (bad(input.input_diff)) return 'input_diff';
  if (bad(input.name)) return 'name';
  if (bad(meta.title) || bad(meta.body) || bad(meta.head_sha)) return 'input_meta';
  if (bad(expectation.file)) return 'file';
  if (bad(expectation.title)) return 'title';
  if (bad(input.notes)) return 'notes';
  return null;
}

/** The refusal with its field, or the normalised case (AC-10, D-P9). */
export function validateCase(input: EvalCaseInput): CaseValidation {
  const name = input.name.trim();
  if (!name) return refuse('name', 'the name is empty');
  const textProblem = unstorableField(input);
  if (textProblem) return refuse(textProblem, 'the text holds a character that cannot be stored');
  const parsed = parseUnifiedDiff(input.input_diff);
  if (parsed.files.length === 0) return refuse('input_diff', 'the diff cannot be parsed');
  // The engine makes one call per file block: bound the files, and refuse a repeated path.
  if (parsed.files.length > EVAL_DIFF_FILES_MAX) {
    return refuse('input_diff', `the diff has more than ${EVAL_DIFF_FILES_MAX} files`);
  }
  if (new Set(parsed.files.map((f) => f.path)).size !== parsed.files.length) {
    return refuse('input_diff', 'a file appears twice in the diff');
  }
  if (parsed.files.some((f) => f.hunks.some((h) => h.file !== f.path))) {
    return refuse('input_diff', 'separate the files with diff --git lines');
  }
  if (hasUnboundedHunk(parsed.files)) {
    return refuse('input_diff', 'a hunk declares lines that its body does not hold');
  }
  if (!parsed.files.some((f) => f.path === input.expectation.file)) {
    return refuse('file', 'the file is not in the diff');
  }
  const lineProblem = checkLines(input);
  if (lineProblem) return lineProblem;
  const { expectation, input_meta } = input;
  return {
    ok: true,
    case: {
      name,
      input_diff: input.input_diff,
      input_meta: { title: input_meta.title, body: input_meta.body, head_sha: input_meta.head_sha ?? null },
      expectation: {
        ...expectation,
        severity: expectation.severity ?? null,
        category: expectation.category ?? null,
        title: expectation.title ?? null,
      },
      source_finding_id: input.source_finding_id ?? null,
      notes: input.notes ?? null,
    },
  };
}

// ---------------------------------------------------------------- drafts

function slugOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** `must-find-<slug>` or `no-<slug>`, at most `EVAL_NAME_MAX` characters. */
function draftName(type: EvalExpectationType, title: string): string {
  const prefix = type === 'must_find' ? 'must-find-' : 'no-';
  const slug = slugOf(title) || 'finding';
  return (prefix + slug).slice(0, EVAL_NAME_MAX).replace(/-+$/, '');
}

export interface DraftCaseArgs {
  type: EvalExpectationType;
  finding: Pick<Finding, 'id' | 'title' | 'file' | 'start_line' | 'end_line' | 'severity' | 'category'>;
  /** The frozen diff of the finding's file (never cut). */
  diff: string;
  meta: { title: string; body: string; head_sha?: string | null };
}

/** A case made from a decided finding (AC-2); title and body are cut to the limits. */
export function draftCase({ type, finding, diff, meta }: DraftCaseArgs): EvalCaseInput {
  return {
    name: draftName(type, finding.title),
    input_diff: diff,
    input_meta: {
      title: stripUnstorable(meta.title.slice(0, EVAL_TITLE_MAX)),
      body: stripUnstorable(meta.body.slice(0, EVAL_BODY_MAX)),
      head_sha: meta.head_sha ?? null,
    },
    expectation: {
      type,
      file: finding.file,
      start_line: Math.min(finding.start_line, finding.end_line),
      end_line: Math.max(finding.start_line, finding.end_line),
      severity: finding.severity,
      category: finding.category,
      title: stripUnstorable(finding.title.slice(0, EVAL_TITLE_MAX)),
    },
    source_finding_id: finding.id,
    notes: null,
  };
}

/** True when a save changes what a run sees, so the dataset version rises (AC-18, AC-19). */
export function isContentChange(before: EvalCaseInput, after: EvalCaseInput): boolean {
  const a = before.expectation;
  const b = after.expectation;
  return (
    before.input_diff !== after.input_diff ||
    before.input_meta.title !== after.input_meta.title ||
    before.input_meta.body !== after.input_meta.body ||
    a.type !== b.type ||
    a.file !== b.file ||
    a.start_line !== b.start_line ||
    a.end_line !== b.end_line
  );
}

// ---------------------------------------------------------------- outcomes and cost

export interface OutcomeTrial {
  status: 'answered' | 'error';
  pass: boolean | null;
  labels: EvalFindingLabel[];
}

/** Outcome of a case in one run; outdated when the case changed after it (D-P4). */
export function lastOutcome(
  run: { id: string; datasetVersion: number },
  contentVersion: number,
  trials: OutcomeTrial[],
): EvalLastOutcome | null {
  if (trials.length === 0) return null;
  return summarizeOutcome('run', run.id, trials, contentVersion > run.datasetVersion);
}

function summarizeOutcome(
  source: EvalLastOutcome['source'],
  runId: string | null,
  trials: OutcomeTrial[],
  outdated: boolean,
): EvalLastOutcome {
  return {
    source,
    run_id: runId,
    outcome: caseOutcome(trials),
    trials: trials.length,
    trials_passed: trials.filter((t) => t.pass === true).length,
    matched: trials.reduce((n, t) => n + t.labels.filter((l) => l !== 'unlabelled').length, 0),
    outdated,
  };
}

/** Outcome of the test run saved with a case; outdated when the content changed after it (AC-58). */
export function trialOutcome(saved: SavedCaseTrial, contentVersion: number): EvalLastOutcome {
  return summarizeOutcome('trial', null, [outcomeTrial(saved.result)], contentVersion > saved.content_version);
}

/**
 * The outcome shown for a case: the latest scored run (when it holds results of
 * the case) or the saved test run, whichever started later; a tie is the run.
 */
export function chooseOutcome(
  record: Pick<EvalCaseRecord, 'id' | 'contentVersion' | 'lastTrial'>,
  scored: { run: { id: string; datasetVersion: number; startedAt: Date }; results: EvalTrialResult[] } | null,
): EvalLastOutcome | null {
  const fromRun = scored
    ? lastOutcome(scored.run, record.contentVersion, scored.results.filter((r) => r.case_id === record.id).map(outcomeTrial))
    : null;
  const saved = record.lastTrial;
  if (!saved) return fromRun;
  if (!fromRun || !scored) return trialOutcome(saved, record.contentVersion);
  return Date.parse(saved.started_at) > scored.run.startedAt.getTime() ? trialOutcome(saved, record.contentVersion) : fromRun;
}

/** Sum of the known costs; `null` when none is known; incomplete when one is missing (D-P11). */
export function sumCost(costs: (number | null)[]): { cost_usd: number | null; cost_complete: boolean } {
  const known = costs.filter((c): c is number => c !== null);
  return {
    cost_usd: known.length === 0 ? null : known.reduce((a, b) => a + b, 0),
    cost_complete: known.length === costs.length,
  };
}

/** Run `fn` over the items, at most `limit` at once; results keep the item order. */
export async function mapPool<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index] as T, index);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker));
  return out;
}

// ---------------------------------------------------------------- DTO mappers

/** The stored labels of a trial result, for `lastOutcome`. */
export function outcomeTrial(result: EvalTrialResult): OutcomeTrial {
  return { status: result.status, pass: result.pass, labels: result.kept.map((k) => k.label) };
}

export function mapCase(record: EvalCaseRecord, ownerKind: 'agent' | 'skill', last: EvalLastOutcome | null): EvalCase {
  return {
    id: record.id,
    owner_kind: ownerKind,
    owner_id: record.ownerId,
    name: record.name,
    input_diff: record.inputDiff,
    input_meta: record.inputMeta,
    expectation: record.expectation,
    source_finding_id: record.sourceFindingId,
    notes: record.notes,
    last_outcome: last,
  };
}

export function mapTrial(entry: CaseTrialEntry): EvalCaseTrial {
  return { id: entry.id, agent_id: entry.agentId, model: entry.model, status: entry.status, result: entry.result };
}

export function mapRunSummary(r: EvalRunRecord): EvalRunSummary {
  return {
    id: r.id,
    agent_id: r.agentId,
    agent_name: r.agentName,
    agent_version: r.agentVersion,
    provider: r.provider,
    model: r.model,
    dataset_version: r.datasetVersion,
    trials: r.trials,
    status: r.status,
    error: r.error,
    started_at: r.startedAt.toISOString(),
    duration_ms: r.durationMs,
    trials_finished: r.trialsFinished,
    trials_total: r.trialsTotal,
    recall: r.recall,
    precision: r.precision,
    grounding_pass_rate: r.groundingPassRate,
    findings_kept: r.findingsKept,
    invalid_citations: r.invalidCitations,
    cases_passed: r.casesPassed,
    cases_total: r.casesTotal,
    tokens_in: r.tokensIn,
    tokens_out: r.tokensOut,
    cost_usd: r.costUsd,
    cost_complete: r.costComplete,
  };
}

export function mapRunDetail(
  r: EvalRunRecord,
  config: EvalRunConfig,
  cases: EvalSnapshotCase[],
  results: EvalTrialResult[],
): EvalRunDetail {
  return { ...mapRunSummary(r), config, cases, results };
}

/** The structured record logged once when a run ends. Ids, counts and numbers only. */
export function endOfRunLog(
  r: EvalRunRecord,
  calls: { answered: number; failed: number },
): Record<string, unknown> {
  return {
    run_id: r.id,
    agent_id: r.agentId,
    status: r.status,
    calls_answered: calls.answered,
    calls_failed: calls.failed,
    trials_finished: r.trialsFinished,
    trials_total: r.trialsTotal,
    cases_passed: r.casesPassed,
    cases_total: r.casesTotal,
    duration_ms: r.durationMs,
    tokens_in: r.tokensIn,
    tokens_out: r.tokensOut,
    cost_usd: r.costUsd,
    cost_complete: r.costComplete,
  };
}
