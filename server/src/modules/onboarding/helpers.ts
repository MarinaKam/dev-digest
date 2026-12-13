import {
  ONBOARDING_BODY_MAX,
  ONBOARDING_FIRST_TASKS_MAX,
  ONBOARDING_REASON_MAX,
  ONBOARDING_SECTION_ORDER,
  ONBOARDING_TASK_TITLE_MAX,
  type OnboardingDegradedReason,
  type OnboardingNarrative,
  type OnboardingSectionKind,
  type OnboardingTour,
  type OnboardingTourFile,
  type OnboardingTourSection,
  type OnboardingView,
  type OnboardingViewState,
} from '@devdigest/shared';
import { CHAINS_MAX, MIN_KEPT, READING_FILES_MAX, SECTION_TITLES } from './constants.js';
import type {
  CallDecision,
  GenerationLogRecord,
  GenerationOutcome,
  IndexSummary,
  OnboardingFacts,
  RankedFile,
  Skeleton,
  StoredTourRow,
} from './types.js';

// ---- call decision ---------------------------------------------------------

/** AC-19, AC-19a, D-plan-3: a call is due for `full` or `partial` with rank rows. */
export function decideCall(state: Pick<IndexSummary, 'status'>, rankedCount: number): CallDecision {
  if (state.status !== 'full' && state.status !== 'partial') {
    return { call: false, reason: 'index_not_full' };
  }
  if (rankedCount <= 0) return { call: false, reason: 'no_rank' };
  return { call: true };
}

// ---- skeleton --------------------------------------------------------------

function emptySection(kind: OnboardingSectionKind): OnboardingTourSection {
  return {
    kind,
    title: SECTION_TITLES[kind],
    body: '',
    diagram: null,
    files: [],
    steps: [],
    tasks: [],
    facts: [],
  };
}

function toFile(row: RankedFile | undefined, path: string): OnboardingTourFile {
  return {
    path,
    why: null,
    rank: row?.rank ?? 0,
    percentile: row?.percentile ?? 0,
    hotness: row?.hotness ?? 0,
  };
}

/** Files of the chains, each once, in chain order. */
export function chainFiles(chains: readonly string[][]): string[] {
  return [...new Set(chains.slice(0, CHAINS_MAX).flat())];
}

/** The five sections from the facts alone, in the fixed order, with no model text (AC-11, AC-21). */
export function buildSkeleton(facts: OnboardingFacts): Skeleton {
  const rankOf = new Map(facts.ranked.map((r) => [r.path, r]));
  const { repo } = facts;
  const byKind: Record<OnboardingSectionKind, OnboardingTourSection> = {
    architecture_overview: {
      ...emptySection('architecture_overview'),
      facts: [
        {
          label: 'languages',
          value: repo.languages.map((l) => `${l.name} (${l.files})`).join(', '),
        },
        { label: 'manifests', value: repo.manifests.join(', ') },
        { label: 'dependencies', value: repo.dependencies.join(', ') },
        { label: 'folders', value: repo.folders.map((f) => `${f.path} (${f.files})`).join(', ') },
        // An empty list is not a fact: the client shows the missing-facts text instead (AC-22).
      ].filter((fact) => fact.value.length > 0),
    },
    critical_paths: {
      ...emptySection('critical_paths'),
      files: chainFiles(facts.chains).map((p) => toFile(rankOf.get(p), p)),
    },
    how_to_run: {
      ...emptySection('how_to_run'),
      steps: repo.commands.map((c) => ({ command: c.command, note: null })),
    },
    guided_reading: {
      ...emptySection('guided_reading'),
      files: facts.ranked.slice(0, READING_FILES_MAX).map((r) => toFile(r, r.path)),
    },
    first_tasks: emptySection('first_tasks'),
  };
  return ONBOARDING_SECTION_ORDER.map((kind) => byKind[kind]);
}

// ---- budget ----------------------------------------------------------------

/** The repository-derived lists the prompt carries, as plain text, by label. */
export function factLists(facts: OnboardingFacts): { label: string; text: string }[] {
  const { repo } = facts;
  return [
    { label: 'languages', text: repo.languages.map((l) => `${l.name}: ${l.files} files`).join('\n') },
    { label: 'manifests', text: repo.manifests.join('\n') },
    { label: 'dependencies', text: repo.dependencies.join('\n') },
    { label: 'folders', text: repo.folders.map((f) => `${f.path}: ${f.files} files`).join('\n') },
    { label: 'commands', text: repo.commands.map((c) => `${c.command} (${c.source})`).join('\n') },
    { label: 'routes', text: repo.routes.map((r) => `${r.route} (${r.file})`).join('\n') },
    {
      label: 'reading-path',
      text: facts.ranked
        .slice(0, READING_FILES_MAX)
        .map((r) => `${r.path} (rank ${r.rank.toFixed(4)}, top ${r.percentile}%)`)
        .join('\n'),
    },
    {
      label: 'critical-paths',
      text: facts.chains
        .slice(0, CHAINS_MAX)
        .map((c) => c.join(' -> '))
        .join('\n'),
    },
  ];
}

export function estimateTokens(
  facts: OnboardingFacts,
  count: (text: string) => number,
  extraText = '',
): number {
  const text = factLists(facts)
    .map((l) => `${l.label}\n${l.text}`)
    .join('\n');
  return count(`${extraText}\n${text}`);
}

/** Largest k in [0, len] with `fits(k)`, or -1 when even k = floor does not fit. */
function largestFit(len: number, floor: number, fits: (k: number) => boolean): number {
  if (!fits(floor)) return -1;
  let lo = floor;
  let hi = len;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(mid)) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

type Trim = (facts: OnboardingFacts, k: number) => OnboardingFacts;

const TRIM_STEPS: { len: (f: OnboardingFacts) => number; floor: number; apply: Trim }[] = [
  {
    len: (f) => f.repo.routes.length,
    floor: 0,
    apply: (f, k) => ({ ...f, repo: { ...f.repo, routes: f.repo.routes.slice(0, k) } }),
  },
  {
    len: (f) => f.repo.dependencies.length,
    floor: 0,
    apply: (f, k) => ({ ...f, repo: { ...f.repo, dependencies: f.repo.dependencies.slice(0, k) } }),
  },
  {
    len: (f) => f.repo.folders.length,
    floor: 0,
    apply: (f, k) => ({ ...f, repo: { ...f.repo, folders: f.repo.folders.slice(0, k) } }),
  },
  {
    len: (f) => f.repo.commands.length,
    floor: 0,
    apply: (f, k) => ({ ...f, repo: { ...f.repo, commands: f.repo.commands.slice(0, k) } }),
  },
  {
    len: (f) => Math.min(f.ranked.length, READING_FILES_MAX),
    floor: MIN_KEPT,
    apply: (f, k) => ({ ...f, ranked: f.ranked.slice(0, k) }),
  },
  {
    len: (f) => Math.min(f.chains.length, CHAINS_MAX),
    floor: MIN_KEPT,
    apply: (f, k) => ({ ...f, chains: f.chains.slice(0, k) }),
  },
];

/**
 * AC-18: trim routes, then dependency names, then folders, then commands, then
 * the reading path and the chains (never below 5 each), until the estimate fits.
 * `extraText` is the fixed part of the prompt that is not a fact list.
 */
export function fitToBudget(
  facts: OnboardingFacts,
  count: (text: string) => number,
  budget: number,
  extraText = '',
): { facts: OnboardingFacts; tokens: number } {
  let current = facts;
  const tokensOf = (f: OnboardingFacts) => estimateTokens(f, count, extraText);
  for (const step of TRIM_STEPS) {
    if (tokensOf(current) <= budget) break;
    const base = current;
    const len = step.len(base);
    const floor = Math.min(step.floor, len);
    const k = largestFit(len, floor, (n) => tokensOf(step.apply(base, n)) <= budget);
    current = step.apply(base, k < 0 ? floor : k);
  }
  return { facts: current, tokens: tokensOf(current) };
}

// ---- grounding -------------------------------------------------------------

function cap(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? t.slice(0, max) : t;
}

/** Index of a path-or-command list: the skeleton item for each key, first occurrence only. */
function indexBy<T>(items: readonly T[], key: (item: T) => string): Map<string, T> {
  const out = new Map<string, T>();
  for (const item of items) if (!out.has(key(item))) out.set(key(item), item);
  return out;
}

function isSafeScope(scope: string): boolean {
  if (scope.length === 0 || scope.startsWith('/') || scope.includes('\\') || scope.includes('\0')) {
    return false;
  }
  return !scope.split('/').includes('..');
}

/** True when `scope` is an indexed file, a facts folder, or a folder prefix of indexed files. */
export function isKnownScope(scope: string, facts: OnboardingFacts): boolean {
  const s = scope.trim().replace(/\/+$/, '');
  if (!isSafeScope(s)) return false;
  const files = [...facts.ranked.map((r) => r.path), ...facts.chains.flat()];
  if (files.includes(s)) return true;
  if (facts.repo.folders.some((f) => f.path.replace(/\/+$/, '') === s)) return true;
  return files.some((p) => p.startsWith(`${s}/`));
}

/**
 * AC-15, AC-16, EC-12, D-plan-5: merge the model's answer into the skeleton.
 * Paths and commands count only when they are in the skeleton lists; the order
 * stays the skeleton's; the model's text is capped; tasks keep the first 3 with
 * a known scope. `facts` are the facts that were sent (after trimming).
 */
export function groundNarrative(
  answer: OnboardingNarrative,
  skeleton: Skeleton,
  facts: OnboardingFacts,
): { sections: OnboardingTourSection[]; dropped: number } {
  let dropped = 0;

  const mergeFiles = (
    section: OnboardingTourSection,
    items: readonly { path: string; why: string }[],
  ): OnboardingTourSection => {
    const known = indexBy(section.files, (f) => f.path);
    const whyOf = new Map<string, string>();
    for (const item of items) {
      if (known.has(item.path) && !whyOf.has(item.path)) whyOf.set(item.path, cap(item.why, ONBOARDING_REASON_MAX));
      else dropped += 1;
    }
    return {
      ...section,
      files: section.files.map((f) => ({ ...f, why: whyOf.get(f.path) ?? null })),
    };
  };

  const sections = skeleton.map((section): OnboardingTourSection => {
    switch (section.kind) {
      case 'architecture_overview':
        return {
          ...section,
          body: cap(answer.architecture.body, ONBOARDING_BODY_MAX),
          diagram: answer.architecture.diagram?.trim() ? answer.architecture.diagram : null,
        };
      case 'critical_paths':
        return mergeFiles(section, answer.critical_paths);
      case 'guided_reading':
        return mergeFiles(section, answer.guided_reading);
      case 'how_to_run': {
        const known = indexBy(section.steps, (s) => s.command);
        const noteOf = new Map<string, string | null>();
        for (const item of answer.how_to_run) {
          if (known.has(item.command) && !noteOf.has(item.command)) {
            noteOf.set(item.command, item.note?.trim() ? cap(item.note, ONBOARDING_REASON_MAX) : null);
          } else dropped += 1;
        }
        return {
          ...section,
          steps: section.steps.map((s) => ({ ...s, note: noteOf.get(s.command) ?? null })),
        };
      }
      default: {
        const valid = answer.first_tasks.filter((t) => t.title.trim() && isKnownScope(t.scope, facts));
        const kept = valid.slice(0, ONBOARDING_FIRST_TASKS_MAX).map((t) => ({
          title: cap(t.title, ONBOARDING_TASK_TITLE_MAX),
          scope: t.scope.trim().replace(/\/+$/, ''),
          complexity: t.complexity,
        }));
        dropped += answer.first_tasks.length - kept.length;
        return { ...section, tasks: kept };
      }
    }
  });
  return { sections, dropped };
}

// ---- errors ----------------------------------------------------------------

type DegradedLlmReason = Extract<
  OnboardingDegradedReason,
  'llm_failed' | 'llm_timeout' | 'llm_invalid_output' | 'llm_unavailable'
>;

/** REC5: one pure mapping from a model-call error to the skeleton reason. */
export function classifyLlmError(err: unknown, signal?: { aborted: boolean }): DegradedLlmReason {
  const e = err as { name?: unknown; code?: unknown; message?: unknown } | null | undefined;
  const name = typeof e?.name === 'string' ? e.name : '';
  const message = typeof e?.message === 'string' ? e.message : '';
  if (e?.code === 'config_error' || name === 'ConfigError') return 'llm_unavailable';
  if (signal?.aborted || name === 'TimeoutError' || name === 'AbortError') return 'llm_timeout';
  if (e?.code === 'structured_output_invalid' || name === 'ZodError' || /schema validation/i.test(message)) return 'llm_invalid_output';
  return 'llm_failed';
}

// ---- DTO and log mapping ---------------------------------------------------

/** The stored tour (API contract, snake_case). */
export function toTour(
  repoId: string,
  index: IndexSummary,
  result: GenerationOutcome,
  now: Date,
): OnboardingTour {
  return {
    repo_id: repoId,
    index_sha: index.lastIndexedSha,
    generated_at: now.toISOString(),
    outcome: result.outcome,
    degraded_reason: result.reason,
    index_status: index.status,
    index_partial_reason: index.status === 'partial' ? (index.partialReason ?? null) : null,
    files_indexed: index.filesIndexed,
    files_total: index.filesIndexed + (index.filesSkipped ?? 0) + (index.filesBounded ?? 0),
    model: result.model,
    llm_calls: result.llmCalls,
    tokens_in: result.tokensIn,
    tokens_out: result.tokensOut,
    cost_usd: result.costUsd,
    sections: result.sections,
  };
}

/** The page state; `stale` when the index moved since the tour was built. */
export function toView(
  state: OnboardingViewState,
  row: StoredTourRow | null,
  currentSha: string | null,
  error: string | null = null,
): OnboardingView {
  return {
    state,
    tour: row?.tour ?? null,
    stale: row !== null && currentSha !== null && row.tour.index_sha !== currentSha,
    error,
  };
}

/** AC-27 / NFR-6: counts, ids and reasons only; never prompt or file text. */
export function toLogRecord(
  repoFullName: string,
  result: GenerationOutcome,
  durationMs: number,
): GenerationLogRecord {
  return {
    repo: repoFullName,
    model: result.model,
    llm_calls: result.llmCalls,
    tokens_in: result.tokensIn,
    tokens_out: result.tokensOut,
    cost_usd: result.costUsd,
    reasoning_tokens: result.reasoningTokens,
    duration_ms: durationMs,
    items_dropped: result.itemsDropped,
    outcome: result.outcome === 'narrative' ? 'ok' : `skeleton:${result.reason ?? 'unknown'}`,
    tokens_estimate: result.inputTokensEstimate,
  };
}
