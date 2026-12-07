import {
  BriefModelOutput,
  FEATURE_MODELS,
  type BriefError,
  type BriefMissing,
  type BriefView,
  type FeatureModelChoice,
  type PrDetail,
  type PrBrief,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { readCloneDocStrict } from '../../platform/clone-docs.js';
import { AppError, ConfigError, NotFoundError } from '../../platform/errors.js';
import { mergeContextPaths } from '../_shared/context-paths.js';
import { classifyFile } from '../_shared/file-role.js';
import type { Logger } from '../_shared/logger.js';
import {
  BRIEF_FEATURE_ID,
  BRIEF_INPUT_BUDGET,
  BRIEF_LLM_REASONING,
  BRIEF_LLM_TEMPERATURE,
  BRIEF_LLM_TIMEOUT_MS,
  PROVIDER_KEY,
  type TrimStep,
} from './constants.js';
import {
  BriefPostCallError,
  allowedPaths,
  buildBriefFacts,
  capAndOrder,
  changedRanges,
  checkPaths,
  countMessages,
  failedUsage,
  fitBriefToBudget,
  parseStoredBrief,
  snapLinesToRanges,
  toBriefError,
  toBriefLogRecord,
  toBriefView,
  toPrBrief,
} from './helpers.js';
import { BRIEF_SYSTEM, buildBriefMessages } from './prompt.js';
import { BriefRepository } from './repository.js';
import type { BriefIssue, BriefSpec, BriefUsage, LineRange } from './types.js';

/** The logger of the request pipeline, as far as a generation needs it. */
export interface BriefLogger {
  info(record: object, message: string): void;
  error(record: object, message: string): void;
}

/** The pull request row as this module needs it. */
interface PullRef {
  id: string;
  repoId: string;
  headSha: string;
}

const STATUS_BY_CODE: Record<BriefError['code'], number> = {
  llm_unavailable: 503,
  llm_failed: 502,
  brief_invalid_output: 502,
  pr_files_unavailable: 422,
};

/** What a generation knows about itself, for the one log record it writes. */
interface RunState {
  choice: FeatureModelChoice;
  attempts: number;
  inputTokens: number | null;
  trimmed: TrimStep[];
  droppedRefs: number;
  snappedLines: number;
  missing: BriefMissing[];
  /** Made right before the model call (NFR-4), so preparation never eats into the 60 s. */
  signal: AbortSignal | null;
}

/**
 * PR Brief use case. `view` reads only stored state (NFR-4); `generate` makes at
 * most one paid model call and stores the result. State is in memory, so the
 * design assumes a single API instance (as intent and onboarding do).
 */
export class BriefService {
  private repo: BriefRepository;
  /** Generations in flight by PR id; a second POST joins the first. */
  private static running = new Map<string, Promise<BriefView>>();
  /** The last generation of a PR that failed. */
  private static lastError = new Map<string, BriefError>();

  constructor(
    private container: Container,
    private logger: BriefLogger,
  ) {
    this.repo = new BriefRepository(container.db);
  }

  /** The page state. No external call (NFR-4). */
  async view(workspaceId: string, prId: string): Promise<BriefView> {
    const pull = await this.requirePull(workspaceId, prId);
    // Run state before the row: a run that ends meanwhile has stored its brief already.
    const generating = BriefService.running.has(prId);
    const lastError = BriefService.lastError.get(prId) ?? null;
    const brief = parseStoredBrief(await this.repo.get(prId));
    return toBriefView({ brief, generating, lastError, currentHeadSha: pull.headSha });
  }

  /** Generate the brief, or join the generation already running for the PR (AC-3). */
  async generate(workspaceId: string, prId: string, log?: Logger): Promise<BriefView> {
    const pull = await this.requirePull(workspaceId, prId);
    // No await between this check and the set: two requests cannot both pass.
    const running = BriefService.running.get(prId);
    if (running) return running;
    BriefService.lastError.delete(prId);
    const promise = this.run(workspaceId, pull, log).finally(() => {
      BriefService.running.delete(prId);
    });
    BriefService.running.set(prId, promise);
    return promise;
  }

  private async run(workspaceId: string, pull: PullRef, log?: Logger): Promise<BriefView> {
    const startedAt = Date.now();
    const headSha = pull.headSha;
    const state: RunState = {
      choice: this.defaultChoice(),
      attempts: 0,
      inputTokens: null,
      trimmed: [],
      droppedRefs: 0,
      snappedLines: 0,
      missing: [],
      signal: null,
    };
    let brief: PrBrief;
    let usage: BriefUsage;
    try {
      const done = await this.compute(workspaceId, pull, state, log);
      brief = done.brief;
      usage = done.usage;
    } catch (err) {
      throw this.fail(pull, state, headSha, startedAt, err);
    }
    this.logger.info(
      toBriefLogRecord({
        prId: pull.id,
        provider: state.choice.provider,
        model: state.choice.model,
        attempts: state.attempts,
        usage,
        inputTokens: state.inputTokens,
        trimmed: state.trimmed,
        droppedRefs: state.droppedRefs,
        snappedLines: state.snappedLines,
        missing: state.missing,
        headSha,
        durationMs: Date.now() - startedAt,
      }),
      'brief: generated',
    );
    // I2: `stale` compares with the head of the row now, after the brief is stored, not the head read at the start.
    const current = await this.requirePull(workspaceId, pull.id);
    return toBriefView({ brief, generating: false, lastError: null, currentHeadSha: current.headSha });
  }

  /** Records the failure (map, log, one record) and returns the error to throw. The stored row is not touched (AC-19). */
  private fail(
    pull: PullRef,
    state: RunState,
    headSha: string,
    startedAt: number,
    err: unknown,
  ): AppError {
    const error: BriefError =
      err instanceof AppError && err.code === 'pr_files_unavailable'
        ? { code: 'pr_files_unavailable', message: err.message }
        : toBriefError(err, state.signal ?? undefined);
    BriefService.lastError.set(pull.id, error);
    // A schema failure and a failure after the answer were paid for: log what they cost; any other failure has no usage.
    const paid = error.code === 'brief_invalid_output' || err instanceof BriefPostCallError;
    const usage = paid ? failedUsage(err) : null;
    this.logger.error(
      toBriefLogRecord({
        prId: pull.id,
        provider: state.choice.provider,
        model: state.choice.model,
        attempts: state.attempts,
        usage,
        inputTokens: state.inputTokens,
        trimmed: state.trimmed,
        droppedRefs: state.droppedRefs,
        snappedLines: state.snappedLines,
        missing: state.missing,
        headSha,
        durationMs: Date.now() - startedAt,
      }),
      'brief: failed',
    );
    return new AppError(error.code, error.message, STATUS_BY_CODE[error.code]);
  }

  private async compute(
    workspaceId: string,
    pull: PullRef,
    state: RunState,
    log?: Logger,
  ): Promise<{ brief: PrBrief; usage: BriefUsage }> {
    const startedAt = Date.now();
    const { detail } = await this.container.pulls.refreshDetail(workspaceId, pull.id, log);
    if (detail.files.length === 0) {
      throw new AppError('pr_files_unavailable', 'PR files unavailable', 422);
    }
    // The brief never computes the intent (AC-10).
    const stored = await this.container.reviewRepo.getIntent(pull.id);
    const blast = await this.container.blast.get(workspaceId, pull.id, log).catch(() => null);
    const specs = await this.readSpecs(workspaceId, pull.repoId);

    const { facts, missing } = buildBriefFacts({
      intent: stored?.intent ?? null,
      blast,
      files: detail.files.map((f) => ({
        path: f.path,
        additions: f.additions,
        deletions: f.deletions,
        role: classifyFile(f.path),
        ranges: changedRanges(f.patch),
      })),
      title: detail.title,
      description: detail.body ?? '',
      linkedIssue: toIssue(detail),
      specs,
    });
    state.missing = missing;
    // Before trimming: `files_capped` drops files the model may still be told about.
    const allowed = allowedPaths(facts);
    const rangesByPath = new Map<string, LineRange[]>(facts.files.map((f) => [f.path, f.ranges]));
    const fitted = fitBriefToBudget(
      facts,
      (text) => this.container.tokenizer.count(text),
      BRIEF_SYSTEM,
      BRIEF_INPUT_BUDGET,
    );
    state.trimmed = fitted.trimmed;
    state.inputTokens = fitted.tokens;
    const messages = buildBriefMessages(fitted.facts, BRIEF_SYSTEM);

    state.choice = await this.resolveModel(workspaceId);
    const { provider, model } = state.choice;
    const key = await this.container.secrets.get(PROVIDER_KEY[provider]);
    if (!key) throw new ConfigError(`No API key for ${provider}`);
    const llm = await this.container.llm(provider);

    // I1: the final messages are counted again; over budget means the model is not called (pre-call failure).
    state.inputTokens = countMessages(messages, (text) => this.container.tokenizer.count(text));
    if (state.inputTokens > BRIEF_INPUT_BUDGET) {
      throw new Error(`The model input is ${state.inputTokens} tokens, over the budget of ${BRIEF_INPUT_BUDGET}`);
    }

    state.attempts = 1;
    const signal = AbortSignal.timeout(BRIEF_LLM_TIMEOUT_MS);
    state.signal = signal;
    const answer = await llm.completeStructured({
      model,
      schema: BriefModelOutput,
      schemaName: 'BriefModelOutput',
      messages,
      temperature: BRIEF_LLM_TEMPERATURE,
      reasoning: BRIEF_LLM_REASONING,
      maxRetries: 0,
      transportRetries: 0,
      timeoutMs: BRIEF_LLM_TIMEOUT_MS,
      signal,
    });
    const usage: BriefUsage = {
      tokensIn: answer.tokensIn,
      tokensOut: answer.tokensOut,
      costUsd: answer.costUsd ?? null,
      reasoningTokens: answer.reasoningTokens ?? null,
    };
    try {
      const checked = checkPaths(answer.data, allowed);
      state.droppedRefs = checked.droppedRefs;
      const snapped = snapLinesToRanges(checked.output, rangesByPath);
      state.snappedLines = snapped.snapped;
      state.choice = { provider, model: answer.model || model };
      const brief = toPrBrief(
        {
          output: capAndOrder(snapped.output),
          intent: facts.intent,
          blastSummary: facts.blast?.summary ?? null,
          missing,
          trimmed: fitted.trimmed,
          droppedRefs: checked.droppedRefs,
          inputTokens: state.inputTokens,
          provider,
          model: state.choice.model,
          attempts: 1,
          ...usage,
          reasoningTokens: usage.reasoningTokens ?? null,
          headSha: pull.headSha,
          durationMs: Date.now() - startedAt,
        },
        new Date().toISOString(),
      );
      await this.repo.upsert(pull.id, brief);
      return { brief, usage };
    } catch (err) {
      // The model call succeeded and was paid for (EC-19).
      throw new BriefPostCallError(err, usage);
    }
  }

  /** Attached documents (agents and skills) read from the clone; a path that cannot be read is skipped (D-plan-8). */
  private async readSpecs(workspaceId: string, repoId: string): Promise<BriefSpec[]> {
    const repo = await this.container.reviewRepo.getRepo(repoId);
    if (!repo?.clonePath) return [];
    const clonePath = repo.clonePath;
    const { agents, skills } = await this.container.agentsRepo.enabledPromptContextPaths(workspaceId);
    const paths = mergeContextPaths(agents.flat(), skills);
    const reads = await Promise.all(
      paths.map(async (path) => ({ path, read: await readCloneDocStrict(clonePath, path) })),
    );
    return reads.flatMap(({ path, read }) => (read.ok ? [{ path, text: read.text }] : []));
  }

  private defaultChoice(): FeatureModelChoice {
    const def = FEATURE_MODELS.find((m) => m.id === BRIEF_FEATURE_ID);
    if (!def) throw new Error('FEATURE_MODELS has no risk_brief entry');
    return { provider: def.defaultProvider, model: def.defaultModel };
  }

  /** The workspace's choice for the feature, else the registry default (AC-17). */
  private async resolveModel(workspaceId: string): Promise<FeatureModelChoice> {
    return (await this.container.featureModelOverride(workspaceId, BRIEF_FEATURE_ID)) ?? this.defaultChoice();
  }

  private async requirePull(workspaceId: string, prId: string): Promise<PullRef> {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    return { id: pull.id, repoId: pull.repoId, headSha: pull.headSha };
  }
}

function toIssue(detail: PrDetail): BriefIssue | null {
  const issue = detail.linked_issue;
  if (!issue) return null;
  return { number: issue.number, title: issue.title, body: issue.body ?? '', state: issue.state };
}
