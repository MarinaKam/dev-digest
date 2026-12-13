import {
  type BlastRadius,
  type BriefError,
  type BriefErrorCode,
  type BriefMissing,
  type BriefModelOutput,
  type BriefView,
  type Intent,
  PrBrief,
  type Risk,
  type SmartDiffRole,
} from '@devdigest/shared';
import { normalizePath } from '../_shared/file-role.js';
import { oneLine } from '../_shared/one-line.js';
import { redactSecrets } from '../_shared/redact.js';
import {
  BRIEF_FOCUS_MAX,
  BRIEF_INPUT_BUDGET,
  BRIEF_RANGES_MAX,
  BRIEF_RISKS_MAX,
  BRIEF_SUMMARY_MAX,
  ISSUE_REFERENCE_PATTERN,
  TRIM_CALLERS_KEPT,
  TRIM_STEPS,
  TRIM_TEXT_CHARS,
  TRUNCATION_MARK,
  type TrimStep,
} from './constants.js';
import { buildBriefMessages } from './prompt.js';
import type {
  BriefBlast,
  BriefFacts,
  BriefFile,
  BriefGeneration,
  BriefIssue,
  BriefLogRecord,
  BriefSpec,
  BriefUsage,
  CountTokens,
  FittedBrief,
  LineRange,
} from './types.js';

// ---- facts -----------------------------------------------------------------

/** Q2: a `#N` reference in the PR body and no issue came back. */
export function isLinkedIssueMissing(body: string, linkedIssue: BriefIssue | null): boolean {
  return ISSUE_REFERENCE_PATTERN.test(body) && linkedIssue === null;
}

/** D-plan-4: null when the answer is unreadable (null = the call threw) or degraded with no data; a partial index counts as present. */
export function blastFacts(blast: BlastRadius | null): BriefBlast | null {
  if (!blast) return null;
  const callers = blast.downstream.flatMap((d) =>
    d.callers.map((c) => ({ symbol: d.symbol, name: c.name, file: c.file, line: c.line })),
  );
  const noData = blast.changed_symbols.length === 0 && callers.length === 0;
  if (blast.degraded && blast.reason !== 'index_partial' && noData) return null;
  return { summary: blast.summary, symbolFiles: blast.changed_symbols.map((s) => s.file), callers };
}

const HUNK_HEADER = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/;

/**
 * AC-44: the changed new-file line ranges of a patch, from the `@@` header lines only (the
 * hunk bodies are never read). A header without `,d` means one line; `d = 0` (pure deletion)
 * has no new-file range. Overlapping and adjacent ranges merge; more than
 * `BRIEF_RANGES_MAX` keeps the largest, in file order.
 */
export function changedRanges(patch: string | null | undefined): LineRange[] {
  if (!patch) return [];
  const found: LineRange[] = [];
  for (const line of patch.split('\n')) {
    if (!line.startsWith('@@')) continue;
    const match = HUNK_HEADER.exec(line);
    if (!match) continue;
    const start = Number(match[1]);
    const length = match[2] === undefined ? 1 : Number(match[2]);
    if (length > 0 && start > 0) found.push([start, start + length - 1]);
  }
  found.sort((a, b) => a[0] - b[0]);
  const merged: LineRange[] = [];
  for (const [start, end] of found) {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + 1) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  if (merged.length <= BRIEF_RANGES_MAX) return merged;
  return merged
    .map((range, i) => ({ range, i }))
    .sort((a, b) => b.range[1] - b.range[0] - (a.range[1] - a.range[0]) || a.i - b.i)
    .slice(0, BRIEF_RANGES_MAX)
    .sort((a, b) => a.i - b.i)
    .map((x) => x.range);
}

export interface BriefInput {
  intent: Intent | null;
  /** The blast answer; null when the call threw. */
  blast: BlastRadius | null;
  files: Array<{ path: string; additions: number; deletions: number; role: SmartDiffRole; ranges?: LineRange[] }>;
  title: string;
  description: string;
  linkedIssue: BriefIssue | null;
  specs: BriefSpec[];
}

/** AC-8: copies the Provenance inputs field by field, so a patch or any other extra field never gets through. */
export function buildBriefFacts(input: BriefInput): { facts: BriefFacts; missing: BriefMissing[] } {
  const blast = blastFacts(input.blast);
  const missing: BriefMissing[] = [];
  if (!input.intent) missing.push('intent');
  if (!blast) missing.push('blast');
  if (input.specs.length === 0) missing.push('specs');
  if (isLinkedIssueMissing(input.description, input.linkedIssue)) missing.push('linked_issue');
  const facts: BriefFacts = {
    title: input.title,
    description: input.description,
    intent: input.intent,
    blast,
    files: input.files.map((f) => ({
      path: f.path,
      additions: f.additions,
      deletions: f.deletions,
      role: f.role,
      ranges: (f.ranges ?? []).map(([start, end]): LineRange => [start, end]),
    })),
    omittedRoles: {},
    filesOmitted: 0,
    linkedIssue: input.linkedIssue,
    specs: input.specs.map((s) => ({ path: s.path, text: s.text })),
  };
  return { facts, missing };
}

/** PR files plus the blast map files: the paths the model may name, exactly as they came in. */
export function allowedPaths(facts: BriefFacts): Set<string> {
  const paths = [
    ...facts.files.map((f) => f.path),
    ...(facts.blast?.symbolFiles ?? []),
    ...(facts.blast?.callers.map((c) => c.file) ?? []),
  ];
  return new Set(paths);
}

// ---- budget ----------------------------------------------------------------

const SECONDARY_ROLES: readonly SmartDiffRole[] = ['boilerplate', 'docs', 'tests'];

type TrimFn = (facts: BriefFacts) => BriefFacts | null;

const dropLargestSpec: TrimFn = (facts) => {
  if (facts.specs.length === 0) return null;
  let largest = 0;
  facts.specs.forEach((s, i) => {
    if (s.text.length > (facts.specs[largest]?.text.length ?? 0)) largest = i;
  });
  return { ...facts, specs: facts.specs.filter((_, i) => i !== largest) };
};

const truncateIssue: TrimFn = (facts) => {
  const issue = facts.linkedIssue;
  if (!issue || issue.body.length <= TRIM_TEXT_CHARS) return null;
  return { ...facts, linkedIssue: { ...issue, body: issue.body.slice(0, TRIM_TEXT_CHARS) } };
};

const truncateDescription: TrimFn = (facts) => {
  if (facts.description.length <= TRIM_TEXT_CHARS) return null;
  return { ...facts, description: facts.description.slice(0, TRIM_TEXT_CHARS) };
};

/** Top callers by how many callers their file has, stable on ties. */
const cutCallers: TrimFn = (facts) => {
  const blast = facts.blast;
  if (!blast || blast.callers.length <= TRIM_CALLERS_KEPT) return null;
  const perFile = new Map<string, number>();
  for (const c of blast.callers) perFile.set(c.file, (perFile.get(c.file) ?? 0) + 1);
  const ranked = [...blast.callers].sort((a, b) => (perFile.get(b.file) ?? 0) - (perFile.get(a.file) ?? 0));
  return { ...facts, blast: { ...blast, callers: ranked.slice(0, TRIM_CALLERS_KEPT) } };
};

const collapseSecondaryFiles: TrimFn = (facts) => {
  const secondary = facts.files.filter((f) => SECONDARY_ROLES.includes(f.role));
  if (secondary.length === 0) return null;
  const omittedRoles = { ...facts.omittedRoles };
  for (const f of secondary) omittedRoles[f.role] = (omittedRoles[f.role] ?? 0) + 1;
  return { ...facts, files: facts.files.filter((f) => !SECONDARY_ROLES.includes(f.role)), omittedRoles };
};

const changedLines = (f: BriefFile): number => f.additions + f.deletions;

function keepLargest(facts: BriefFacts, keep: number): BriefFacts {
  const kept = new Set(
    facts.files
      .map((f, i) => ({ i, lines: changedLines(f) }))
      .sort((a, b) => b.lines - a.lines || a.i - b.i)
      .slice(0, keep)
      .map((x) => x.i),
  );
  return {
    ...facts,
    files: facts.files.filter((_, i) => kept.has(i)),
    filesOmitted: facts.filesOmitted + (facts.files.length - kept.size),
  };
}

function measure(facts: BriefFacts, count: CountTokens, systemText: string): number {
  return countMessages(buildBriefMessages(facts, systemText), count);
}

/** Largest number of kept files that fits, by bisection (the count only shrinks as files go). */
function fitFiles(facts: BriefFacts, fits: (f: BriefFacts) => boolean): BriefFacts {
  let lo = 0;
  let hi = facts.files.length - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(keepLargest(facts, mid))) lo = mid;
    else hi = mid - 1;
  }
  return keepLargest(facts, lo);
}

/** The text of `text` cut to `keep` characters plus the truncation mark; unchanged when it is not longer. */
function cutText(text: string, keep: number): string {
  if (keep >= text.length) return text;
  let head = text.slice(0, keep);
  const last = head.charCodeAt(head.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) head = head.slice(0, -1); // never leave half a surrogate pair
  return head + TRUNCATION_MARK;
}

function intentChars(intent: Intent): number {
  return [intent.intent, ...intent.in_scope, ...intent.out_of_scope].reduce((sum, s) => sum + s.length, 0);
}

/** The Intent texts cut to `keep` characters in all, in reading order; list items past the allowance go. */
function shrinkIntent(intent: Intent, keep: number): Intent {
  let left = keep;
  const take = (text: string): string => {
    const out = cutText(text, left);
    left = Math.max(0, left - text.length);
    return out;
  };
  const list = (items: string[]): string[] => items.flatMap((item) => (left > 0 ? [take(item)] : []));
  return { ...intent, intent: take(intent.intent), in_scope: list(intent.in_scope), out_of_scope: list(intent.out_of_scope) };
}

/** A never-trimmed text, shortened by character count. `size` is 0 when there is nothing to cut. */
interface CutStage {
  size: (f: BriefFacts) => number;
  /** The strings the stage renders, to rank the texts by tokens. */
  parts: (f: BriefFacts) => string[];
  build: (f: BriefFacts, keep: number) => BriefFacts;
}

/** The three texts that are never trimmed by an earlier step. The stored brief keeps the full values. */
const CUT_STAGES: CutStage[] = [
  {
    size: (f) => (f.intent ? intentChars(f.intent) : 0),
    parts: (f) => (f.intent ? [f.intent.intent, ...f.intent.in_scope, ...f.intent.out_of_scope] : []),
    build: (f, keep) => (f.intent ? { ...f, intent: shrinkIntent(f.intent, keep) } : f),
  },
  {
    size: (f) => f.blast?.summary.length ?? 0,
    parts: (f) => (f.blast ? [f.blast.summary] : []),
    build: (f, keep) => (f.blast ? { ...f, blast: { ...f.blast, summary: cutText(f.blast.summary, keep) } } : f),
  },
  { size: (f) => f.title.length, parts: (f) => [f.title], build: (f, keep) => ({ ...f, title: cutText(f.title, keep) }) },
];

/** `facts` with every text above `level` tokens cut to the most that stays within it; the others keep their content. */
function cutToLevel(facts: BriefFacts, level: number, count: CountTokens): BriefFacts {
  let current = facts;
  for (const stage of CUT_STAGES) {
    const tokens = (f: BriefFacts): number => stage.parts(f).reduce((sum, part) => sum + count(part), 0);
    const size = stage.size(current);
    if (size === 0 || tokens(current) <= level) continue;
    let lo = 0;
    let hi = size - 1;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (tokens(stage.build(current, mid)) <= level) lo = mid;
      else hi = mid - 1;
    }
    current = stage.build(current, lo);
  }
  return current;
}

/**
 * Cuts only what is too big: the largest texts come down to one common level of tokens (the largest
 * level that fits, by bisection), so a small text stays whole whenever the big ones can absorb the
 * overflow. A level is taken only after `fits` accepted it. Returns `facts` itself when nothing was cut.
 */
function cutNeverTrimmed(facts: BriefFacts, fits: (f: BriefFacts) => boolean, count: CountTokens): BriefFacts {
  if (fits(facts)) return facts;
  const biggest = Math.max(0, ...CUT_STAGES.map((st) => st.parts(facts).reduce((sum, part) => sum + count(part), 0)));
  let lo = 0;
  const floor = cutToLevel(facts, 0, count);
  if (!fits(floor)) return floor;
  let hi = biggest - 1;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(cutToLevel(facts, mid, count))) lo = mid;
    else hi = mid - 1;
  }
  return cutToLevel(facts, lo, count);
}

/** Tokens of all messages, by the given counter. */
export function countMessages(messages: ReadonlyArray<{ content: string }>, count: CountTokens): number {
  return messages.reduce((sum, m) => sum + count(m.content), 0);
}

const STEPS: Array<{ name: TrimStep; trim: TrimFn; repeat: boolean }> = [
  { name: TRIM_STEPS.specs, trim: dropLargestSpec, repeat: true },
  { name: TRIM_STEPS.linkedIssueBody, trim: truncateIssue, repeat: false },
  { name: TRIM_STEPS.description, trim: truncateDescription, repeat: false },
  { name: TRIM_STEPS.blastCallers, trim: cutCallers, repeat: false },
  { name: TRIM_STEPS.secondaryFiles, trim: collapseSecondaryFiles, repeat: false },
];

/**
 * NFR-1: counts all messages, trims in order, re-counts after each step, stops as soon as it fits.
 * Last step `over_budget_cut` shortens the largest of the never-trimmed texts (Intent, blast summary, title) to a common level; only the system text and the
 * untrimmable path lists can still leave `tokens` above `budget`, which the caller must check.
 */
export function fitBriefToBudget(
  facts: BriefFacts,
  count: CountTokens,
  systemText: string,
  budget: number = BRIEF_INPUT_BUDGET,
): FittedBrief {
  const trimmed: TrimStep[] = [];
  let current = facts;
  let tokens = measure(current, count, systemText);
  for (const step of STEPS) {
    let applied = false;
    while (tokens > budget) {
      const next = step.trim(current);
      if (!next) break;
      current = next;
      applied = true;
      tokens = measure(current, count, systemText);
      if (!step.repeat) break;
    }
    if (applied) trimmed.push(step.name);
  }
  if (tokens > budget && current.files.length > 0) {
    current = fitFiles(current, (f) => measure(f, count, systemText) <= budget);
    tokens = measure(current, count, systemText);
    trimmed.push(TRIM_STEPS.filesCapped);
  }
  if (tokens > budget) {
    const cut = cutNeverTrimmed(current, (f) => measure(f, count, systemText) <= budget, count);
    if (cut !== current) {
      current = cut;
      tokens = measure(current, count, systemText);
      trimmed.push(TRIM_STEPS.overBudgetCut);
    }
  }
  return { facts: current, tokens, trimmed };
}

// ---- model output ----------------------------------------------------------

/** Same file under spelling variants: trimmed, `./` and backslashes gone, repeated slashes collapsed. Case-sensitive. */
function pathKey(path: string): string {
  return normalizePath(path.trim().replace(/\\/g, '/').replace(/\/{2,}/g, '/'));
}

/** key → the allowed path as it came in; `null` when two allowed paths share the key (ambiguous). */
function canonicalIndex(allowed: ReadonlySet<string>): Map<string, string | null> {
  const index = new Map<string, string | null>();
  for (const path of allowed) {
    const key = pathKey(path);
    index.set(key, index.has(key) && index.get(key) !== path ? null : path);
  }
  return index;
}

/** `path`, `path:start` or `path:start-end` → the allowed spelling of the path plus the suffix; null when not allowed. */
function canonicalRef(ref: string, index: ReadonlyMap<string, string | null>): string | null {
  const match = /^(.*?)(:\d+(?:-\d+)?)?$/.exec(ref.trim());
  const canonical = index.get(pathKey(match?.[1] ?? ref));
  return canonical ? canonical + (match?.[2] ?? '') : null;
}

/**
 * AC-21: drops refs and focus items outside `allowed`, and a risk whose refs are all gone.
 * Every path kept is byte-equal to an entry of `allowed` (the client compares exactly).
 */
export function checkPaths(
  output: BriefModelOutput,
  allowed: ReadonlySet<string>,
): { output: BriefModelOutput; droppedRefs: number } {
  const index = canonicalIndex(allowed);
  let droppedRefs = 0;
  const risks: Risk[] = [];
  for (const risk of output.risks) {
    const refs = risk.file_refs.flatMap((ref) => canonicalRef(ref, index) ?? []);
    droppedRefs += risk.file_refs.length - refs.length;
    if (refs.length > 0) risks.push({ ...risk, file_refs: refs });
  }
  const review_focus = output.review_focus.flatMap((item) => {
    const file = index.get(pathKey(item.file));
    return file ? [{ ...item, file }] : [];
  });
  droppedRefs += output.review_focus.length - review_focus.length;
  return { output: { ...output, risks, review_focus }, droppedRefs };
}

/** The range nearest to `line` (by distance, the earlier on a tie). */
function nearestRange(line: number, ranges: readonly LineRange[]): LineRange | null {
  let best: LineRange | null = null;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const range of ranges) {
    const distance = line < range[0] ? range[0] - line : line > range[1] ? line - range[1] : 0;
    if (distance < bestDistance) {
      best = range;
      bestDistance = distance;
    }
  }
  return best;
}

const inAnyRange = (line: number, ranges: readonly LineRange[]): boolean =>
  ranges.some(([start, end]) => line >= start && line <= end);

/**
 * AC-44: a Review focus line, or a risk ref start, outside every changed range of its PR file moves to
 * the start of the nearest range. Paths must already be checked (`checkPaths`). Files with no ranges
 * (blast-only files, binary files) are left as they are. `snapped` counts the moved items.
 */
export function snapLinesToRanges(
  output: BriefModelOutput,
  rangesByPath: ReadonlyMap<string, readonly LineRange[]>,
): { output: BriefModelOutput; snapped: number } {
  let snapped = 0;
  const snapRef = (ref: string): string => {
    const match = /^(.*?):(\d+)(?:-(\d+))?$/.exec(ref);
    const ranges = match ? rangesByPath.get(match[1] ?? '') : undefined;
    if (!match || !ranges || ranges.length === 0) return ref;
    const start = Number(match[2]);
    if (inAnyRange(start, ranges)) return ref;
    const target = nearestRange(start, ranges);
    if (!target) return ref;
    snapped++;
    const end = match[3] === undefined ? null : Number(match[3]);
    return end !== null && end >= target[0] ? `${match[1]}:${target[0]}-${end}` : `${match[1]}:${target[0]}`;
  };
  const risks = output.risks.map((risk) => ({ ...risk, file_refs: risk.file_refs.map(snapRef) }));
  const review_focus = output.review_focus.map((item) => {
    const ranges = rangesByPath.get(item.file);
    if (!ranges || ranges.length === 0 || inAnyRange(item.line, ranges)) return item;
    const target = nearestRange(item.line, ranges);
    if (!target) return item;
    snapped++;
    return { ...item, line: target[0] };
  });
  return { output: { ...output, risks, review_focus }, snapped };
}

const SEVERITY_RANK: Record<Risk['severity'], number> = { high: 0, medium: 1, low: 2 };

/** AC-22: 6 risks high → medium → low (stable), 6 focus items in model order, summary at most 600 characters. */
export function capAndOrder(output: BriefModelOutput): BriefModelOutput {
  const risks = output.risks
    .map((risk, i) => ({ risk, i }))
    .sort((a, b) => SEVERITY_RANK[a.risk.severity] - SEVERITY_RANK[b.risk.severity] || a.i - b.i)
    .map((x) => x.risk)
    .slice(0, BRIEF_RISKS_MAX);
  return {
    summary: output.summary.slice(0, BRIEF_SUMMARY_MAX),
    risks,
    review_focus: output.review_focus.slice(0, BRIEF_FOCUS_MAX),
  };
}

// ---- errors ----------------------------------------------------------------

export type BriefLlmErrorCode = Exclude<BriefErrorCode, 'pr_files_unavailable'>;

/** D-plan-3: one pure mapping from a model-call or post-parse error to the brief error code. */
export function classifyBriefError(err: unknown, signal?: { aborted: boolean }): BriefLlmErrorCode {
  const e = err as { name?: unknown; code?: unknown; message?: unknown } | null | undefined;
  const name = typeof e?.name === 'string' ? e.name : '';
  const message = typeof e?.message === 'string' ? e.message : '';
  if (e?.code === 'config_error' || name === 'ConfigError') return 'llm_unavailable';
  if (
    e?.code === 'structured_output_invalid' ||
    e?.code === 'brief_invalid_output' ||
    name === 'ZodError' ||
    /schema validation/i.test(message)
  ) {
    return 'brief_invalid_output';
  }
  if (signal?.aborted || name === 'TimeoutError' || name === 'AbortError') return 'llm_failed';
  return 'llm_failed';
}

const ERROR_LABELS: Record<BriefLlmErrorCode, string> = {
  llm_unavailable: 'The model provider is not configured',
  llm_failed: 'The model call failed',
  brief_invalid_output: 'The model returned an unusable brief',
};

/** EC-19: a failure after the model call succeeded (e.g. the store failed); it carries the paid call's usage. */
export class BriefPostCallError extends Error {
  constructor(
    readonly cause: unknown,
    readonly usage: BriefUsage,
  ) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'BriefPostCallError';
  }
}

function oneLineDetail(err: unknown): string {
  const raw = (err as { message?: unknown } | null)?.message;
  return typeof raw === 'string' && raw.trim() ? oneLine(redactSecrets(raw)) : '';
}

/** The error stored and shown: provider text is redacted and cut to one line first. */
export function toBriefError(err: unknown, signal?: { aborted: boolean }): BriefError {
  if (err instanceof BriefPostCallError) {
    const detail = oneLineDetail(err.cause);
    const label = 'The brief could not be saved';
    return { code: 'llm_failed', message: detail ? `${label}: ${detail}` : label };
  }
  const code = classifyBriefError(err, signal);
  const detail = oneLineDetail(err);
  return { code, message: detail ? `${ERROR_LABELS[code]}: ${detail}` : ERROR_LABELS[code] };
}

/** D-plan-11: the usage of a paid call that failed the schema; null for any other error. A post-call failure keeps the successful answer's usage (EC-19). */
export function failedUsage(err: unknown): BriefUsage | null {
  if (err instanceof BriefPostCallError) return err.usage;
  const e = err as { code?: unknown; tokensIn?: unknown; tokensOut?: unknown; costUsd?: unknown } | null;
  if (e?.code !== 'structured_output_invalid') return null;
  if (typeof e.tokensIn !== 'number' || typeof e.tokensOut !== 'number') return null;
  return { tokensIn: e.tokensIn, tokensOut: e.tokensOut, costUsd: typeof e.costUsd === 'number' ? e.costUsd : null };
}

// ---- DTO and log mapping ---------------------------------------------------

/** AC-24: the head SHA is the one the generation read, not a later one. */
export function toPrBrief(gen: BriefGeneration, generatedAt: string): PrBrief {
  return {
    summary: gen.output.summary,
    risks: gen.output.risks,
    review_focus: gen.output.review_focus,
    intent: gen.intent,
    blast_summary: gen.blastSummary,
    missing: gen.missing,
    head_sha: gen.headSha,
    generated_at: generatedAt,
    model: `${gen.provider}/${gen.model}`,
    tokens_in: gen.tokensIn,
    tokens_out: gen.tokensOut,
    cost_usd: gen.costUsd,
  };
}

/** EC-18: a stored value that no longer matches the contract reads as no brief. */
export function parseStoredBrief(raw: unknown): PrBrief | null {
  const parsed = PrBrief.safeParse(raw);
  return parsed.success ? parsed.data : null;
}

export function toBriefView(args: {
  brief: PrBrief | null;
  generating: boolean;
  lastError: BriefError | null;
  currentHeadSha: string;
}): BriefView {
  const { brief } = args;
  return {
    status: args.generating ? 'generating' : brief ? 'ready' : 'none',
    brief,
    stale: brief !== null && brief.head_sha !== args.currentHeadSha,
    current_head_sha: args.currentHeadSha,
    last_error: args.lastError,
  };
}

/** AC-20 / D-plan-10: no prompt text; null usage stays null, never 0. */
export function toBriefLogRecord(args: {
  prId: string;
  provider: string;
  model: string;
  attempts: number;
  usage: BriefUsage | null;
  inputTokens: number | null;
  trimmed: TrimStep[];
  droppedRefs: number;
  snappedLines: number;
  missing: BriefMissing[];
  headSha: string;
  durationMs: number;
}): BriefLogRecord {
  return {
    pr_id: args.prId,
    provider: args.provider,
    model: args.model,
    attempts: args.attempts,
    tokens_in: args.usage?.tokensIn ?? null,
    tokens_out: args.usage?.tokensOut ?? null,
    reasoning_tokens: args.usage?.reasoningTokens ?? null,
    cost_usd: args.usage?.costUsd ?? null,
    input_tokens: args.inputTokens,
    trimmed: args.trimmed,
    dropped_refs: args.droppedRefs,
    snapped_lines: args.snappedLines,
    missing: args.missing,
    head_sha: args.headSha,
    duration_ms: args.durationMs,
  };
}
