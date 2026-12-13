import type {
  Finding,
  Intent,
  LLMProvider,
  LlmAttempt,
  PromptAssembly,
  Review,
  RunEventKind,
  UnifiedDiff,
} from '@devdigest/shared';
import { Review as ReviewSchema } from '@devdigest/shared';
import {
  assemblePrompt,
  type PromptMeasure,
  type PromptSectionInfo,
  type PromptSkill,
  type PromptSpec,
} from '../prompt.js';
import { groundFindings, groundingSummary } from '../grounding.js';
import type { StreamableRequest } from '../llm/stream.js';
import { reduceReviews, scoreFromFindings, sliceDiff } from './reduce.js';

/**
 * reviewPullRequest — the review engine entry point.
 *
 * given (diff + resolved agent inputs + injected LLM) → grounded Review.
 *
 * This is the pure core lifted out of the server's `ReviewService.runOneAgent`:
 * assemble prompt → single-pass OR map-reduce per file → reduce → SHARED
 * citation-grounding gate. It performs NO I/O beyond the injected LLM provider
 * (no DB, GitHub, fs, memory retrieval, intent, or persistence) — those stay in
 * the caller (server persists + streams SSE; runner posts + writes an artifact).
 *
 * Skill bodies / memory / specs are RESOLVED strings here: the caller turns
 * AgentManifest skill slugs into bodies (DB in the studio, fs in the runner).
 */

/** Default map-reduce threshold (matches the server's FILE_MAP_THRESHOLD_LINES). */
export const DEFAULT_MAP_THRESHOLD_LINES = 400;
/** Default structured-output reprompt retries (matches REVIEW_MAX_RETRIES). */
export const DEFAULT_REVIEW_MAX_RETRIES = 2;
/**
 * Wall-clock budget of ONE model call (one chunk), its transport retries and
 * JSON reprompts included. Three stalled attempts at the provider's 180 s
 * limit plus backoff take about 9 min, so 12 min lets a call use every retry
 * and still ends well under the 25 min hang that prompted it. Each call gets
 * its own budget, so a review's limit grows with its calls: a map-reduce
 * review of 30 files is bounded by 30 x 12 min, not cut at 12 min in all.
 */
export const DEFAULT_CALL_BUDGET_MS = 12 * 60_000;

export type ReviewStrategy = 'auto' | 'single-pass' | 'map-reduce';
export type ReviewMode = 'single-pass' | 'map-reduce';

/** Progress event emitted during a review (server → SSE bus, runner → log). */
export interface ReviewEvent {
  kind: RunEventKind;
  msg: string;
  data?: unknown;
}

/**
 * One assembled prompt, reported right before its model call. Descriptors only:
 * names, sources and sizes, never the text of a section.
 */
export interface PromptAssembledEvent {
  /** The chunk's label: a file path in map-reduce, 'all files' in single-pass. */
  chunk: string;
  /** 0-based position of the chunk, and how many there are. */
  index: number;
  total: number;
  mode: ReviewMode;
  sections: PromptSectionInfo[];
}

export interface ReviewInput {
  /** Agent system prompt (trusted). */
  systemPrompt: string;
  /** Model id understood by the injected provider (e.g. 'deepseek/deepseek-v4-flash'). */
  model: string;
  /** The PR's unified diff (already parsed; hunks carry new-side line numbers). */
  diff: UnifiedDiff;
  /** Injected LLM provider (OpenRouter in CI, OpenAI/Anthropic in the studio). */
  llm: LLMProvider;
  /** 'auto' (default) picks single-pass unless the diff is large + multi-file. */
  strategy?: ReviewStrategy;
  /** The agent's enabled, linked skills in link order (resolved, NOT slugs). */
  skills?: PromptSkill[];
  /** Curated memory items. */
  memory?: string[];
  /** Project-context documents in prompt order (untrusted; path-labelled blocks downstream). */
  specs?: PromptSpec[];
  /**
   * Optional callers-of-changed-symbols digest (T1.3). Untrusted; rendered
   * before the diff section. Empty/undefined → section omitted.
   */
  callers?: string;
  /** Derived PR intent and scope. Untrusted; rendered between callers and the
      diff, with a trusted scope rule. Absent → prompt unchanged. */
  intent?: Intent;
  /**
   * Optional repo skeleton / map (T3). Untrusted; rendered before the project
   * context section. Empty/undefined → section omitted.
   */
  repoMap?: string;
  /** PR author's description/body (untrusted; truncated + delimiter-wrapped in
      the prompt). Empty/undefined → section omitted. */
  prDescription?: string;
  /** Task framing line, e.g. "Review PR #482 …". */
  task?: string;
  /** Override the structured-output retry budget. */
  maxRetries?: number;
  /** Override the map-reduce line threshold. */
  mapThresholdLines?: number;
  /** Override the time budget of each model call (ms); see DEFAULT_CALL_BUDGET_MS. */
  budgetMs?: number;
  /**
   * OpenRouter session id — forwarded on every LLM call so all chunks of this
   * review group into one session in the OpenRouter dashboard.
   */
  sessionId?: string;
  /** Progress sink. */
  onEvent?: (e: ReviewEvent) => void;
  /**
   * Called once per model call with the section descriptors of that call's
   * prompt (see PromptAssembledEvent). Pure observation: it cannot change the
   * prompt, and it receives no section text.
   */
  onPromptAssembled?: (e: PromptAssembledEvent) => void;
  /**
   * Measures of each section's text, computed here so the text stays inside
   * this package. Both are optional; without them a descriptor has only
   * `chars`. The prompt itself is the same either way.
   */
  measure?: PromptMeasure;
  /**
   * Cancellation checkpoint, called before each (expensive) chunk LLM call.
   * Supply a function that THROWS to abort mid-run (the caller owns the error
   * type, e.g. the server's RunCancelledError); the engine stays agnostic.
   */
  checkCancelled?: () => void;
}

export interface ReviewOutcome {
  /** The reduced, GROUNDED review (findings that survived the citation gate). */
  review: Review;
  /** Human-readable grounding summary, e.g. "3/4 passed". */
  grounding: string;
  /** Findings dropped by grounding, with reasons (for logs / "never go silent"). */
  dropped: { finding: Finding; reason: string }[];
  /** Which path ran. */
  mode: ReviewMode;
  /** Prompt assembly (for the run trace). Single-pass: the one call; map-reduce: the whole-diff assembly. */
  assembly: PromptAssembly;
  /** Per-chunk labels (for the run trace's tool_calls). */
  chunks: { label: string }[];
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  /** Reasoning tokens (inside `tokensOut`); null when any call did not report them. */
  reasoningTokens: number | null;
  /** Joined raw model outputs (for the run trace). */
  raw: string;
}

function selectMode(strategy: ReviewStrategy, diff: UnifiedDiff, threshold: number): ReviewMode {
  if (strategy === 'single-pass') return 'single-pass';
  if (strategy === 'map-reduce') return diff.files.length > 1 ? 'map-reduce' : 'single-pass';
  // auto: map-reduce only when the diff is both large AND multi-file (else 1 call).
  const totalLines = diff.files.reduce((n, f) => n + f.additions + f.deletions, 0);
  return totalLines > threshold && diff.files.length > 1 ? 'map-reduce' : 'single-pass';
}

function formatBudget(ms: number): string {
  return ms >= 60_000 && ms % 60_000 === 0 ? `${ms / 60_000} min` : `${Number((ms / 1000).toFixed(2))} s`;
}

/** Log line for one transport attempt of a model call. */
function attemptLine(a: LlmAttempt): string {
  return `model attempt ${a.attempt}/${a.maxAttempts}: ${a.detail}${a.willRetry ? ', retrying' : ''}`;
}

/**
 * Run `call` under a fresh budget of its own. A budget per call, not one for
 * the whole review, so a map-reduce review's limit scales with its file count.
 */
async function withCallBudget<R>(
  budgetMs: number,
  label: string,
  call: (signal: AbortSignal) => Promise<R>,
): Promise<R> {
  const budget = new AbortController();
  const timer = setTimeout(
    () =>
      budget.abort(
        new Error(`Time budget of ${formatBudget(budgetMs)} for one model call used up (${label})`),
      ),
    budgetMs,
  );
  try {
    return await call(budget.signal);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Put the usage already paid for onto an error leaving the run, keeping the
 * error object itself (message, code, class) untouched so a cancellation is
 * still recognised by its type. The failed call's own usage is added when the
 * error carries it (a `structured_output_invalid` failure, duck-typed so the
 * vendored copies of the class need no `instanceof`). Nothing is added when no
 * usage is known.
 */
function withUsage(
  err: unknown,
  sofar: { tokensIn: number; tokensOut: number; costUsd: number | null },
): unknown {
  if (typeof err !== 'object' || err === null) return err;
  const e = err as { code?: unknown; tokensIn?: unknown; tokensOut?: unknown; costUsd?: unknown };
  const failed =
    e.code === 'structured_output_invalid' && typeof e.tokensIn === 'number' && typeof e.tokensOut === 'number'
      ? { tokensIn: e.tokensIn, tokensOut: e.tokensOut, costUsd: typeof e.costUsd === 'number' ? e.costUsd : null }
      : null;
  const usage = failed
    ? {
        tokensIn: sofar.tokensIn + failed.tokensIn,
        tokensOut: sofar.tokensOut + failed.tokensOut,
        costUsd: sofar.costUsd == null || failed.costUsd == null ? null : sofar.costUsd + failed.costUsd,
      }
    : sofar;
  if (!failed && sofar.tokensIn === 0 && sofar.tokensOut === 0) return err;
  (err as { usage?: unknown }).usage = usage;
  return err;
}

export async function reviewPullRequest(input: ReviewInput): Promise<ReviewOutcome> {
  const budgetMs = input.budgetMs ?? DEFAULT_CALL_BUDGET_MS;
  const threshold = input.mapThresholdLines ?? DEFAULT_MAP_THRESHOLD_LINES;
  const maxRetries = input.maxRetries ?? DEFAULT_REVIEW_MAX_RETRIES;
  const mode = selectMode(input.strategy ?? 'auto', input.diff, threshold);
  const emit = (kind: RunEventKind, msg: string, data?: unknown) =>
    input.onEvent?.({ kind, msg, data });

  const promptParts = {
    system: input.systemPrompt,
    skills: input.skills,
    memory: input.memory,
    specs: input.specs,
    callers: input.callers,
    intent: input.intent,
    repoMap: input.repoMap,
    prDescription: input.prDescription,
    task: input.task,
  };

  // Whole-diff assembly is the trace default; overwritten below for single-pass.
  let assembly: PromptAssembly = assemblePrompt({ ...promptParts, diff: input.diff.raw }).assembly;

  const chunks =
    mode === 'map-reduce'
      ? input.diff.files.map((f) => ({ label: f.path, diffText: sliceDiff(input.diff, f.path) }))
      : [{ label: 'all files', diffText: input.diff.raw }];

  emit(
    'info',
    mode === 'map-reduce'
      ? `Large diff → map-reduce over ${input.diff.files.length} files`
      : `Reviewing ${input.diff.files.length} changed file(s) in one pass`,
  );

  const partials: Review[] = [];
  let tokensIn = 0;
  let tokensOut = 0;
  let costUsd: number | null = 0;
  let reasoningTokens: number | null = 0;
  const raws: string[] = [];

  try {
    for (const [index, chunk] of chunks.entries()) {
      // Cancellation checkpoint — stop before the next (expensive) LLM call.
      input.checkCancelled?.();
      // 'map:' prefix only for the map-reduce path (one call per file). In
      // single-pass there is exactly one chunk (the whole diff) — don't mislabel it.
      emit(
        'tool',
        mode === 'map-reduce' ? `map: reviewing ${chunk.label}` : `Reviewing ${chunk.label} in one pass`,
        { file: chunk.label },
      );
      const a = assemblePrompt({ ...promptParts, diff: chunk.diffText }, input.measure);
      if (mode === 'single-pass') assembly = a.assembly;
      input.onPromptAssembled?.({
        chunk: chunk.label,
        index,
        total: chunks.length,
        mode,
        sections: a.sections,
      });
      const res = await withCallBudget(budgetMs, chunk.label, (signal) => {
        const request: StreamableRequest<Review> = {
          model: input.model,
          schema: ReviewSchema,
          schemaName: 'Review',
          messages: a.messages,
          maxRetries,
          ...(input.sessionId ? { sessionId: input.sessionId } : {}),
          // A long review may think for minutes: end it on silence, not on its length.
          stream: true,
          signal,
          onAttempt: (attempt) =>
            emit(attempt.outcome === 'answered' ? 'info' : 'error', attemptLine(attempt), attempt),
        };
        return input.llm.completeStructured<Review>(request);
      });
      tokensIn += res.tokensIn;
      tokensOut += res.tokensOut;
      costUsd = costUsd == null || res.costUsd == null ? null : costUsd + res.costUsd;
      reasoningTokens =
        reasoningTokens == null || res.reasoningTokens == null ? null : reasoningTokens + res.reasoningTokens;
      raws.push(res.raw);
      partials.push(res.data);
      emit('result', `${chunk.label}: ${res.data.findings.length} candidate finding(s)`);
    }
  } catch (err) {
    throw withUsage(err, { tokensIn, tokensOut, costUsd });
  }

  const merged = reduceReviews(partials);
  emit(
    'result',
    `Reduced to ${merged.findings.length} finding(s); verdict=${merged.verdict}, score=${merged.score}`,
  );

  // SHARED citation-grounding gate (the only post-step; not duplicated per strategy).
  // `kind` is model output, and grounding treats some kinds as full-file (no line
  // gate). No scanner runs in this engine, so every finding here is a plain diff
  // finding: a model-supplied kind must not buy an exemption from the line gate.
  const modelFindings = merged.findings.map((f) => ({ ...f, kind: 'finding' as const }));
  const ground = groundFindings(modelFindings, input.diff);
  const grounding = groundingSummary(ground);
  for (const d of ground.dropped) {
    emit('info', `grounding dropped "${d.finding.title}": ${d.reason}`);
  }
  emit('result', `Citation grounding: ${grounding}`);

  // Score is derived from the findings that SURVIVED grounding (not the model's
  // self-reported number, and not the pre-grounding set) so the score, the
  // findings list, and the deterministic event always agree.
  return {
    review: { ...merged, findings: ground.kept, score: scoreFromFindings(ground.kept) },
    grounding,
    dropped: ground.dropped,
    mode,
    assembly,
    chunks: chunks.map((c) => ({ label: c.label })),
    tokensIn,
    tokensOut,
    costUsd,
    reasoningTokens,
    raw: raws.join('\n---\n'),
  };
}
