import {
  FEATURE_MODELS,
  OnboardingNarrative,
  type FeatureModelChoice,
  type OnboardingDegradedReason,
  type OnboardingGenerateAccepted,
  type OnboardingView,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import {
  INPUT_TOKEN_BUDGET,
  LLM_TEMPERATURE,
  LLM_TIMEOUT_MS,
  ONBOARDING_FEATURE_ID,
  LLM_REASONING,
  OUTPUT_MAX_TOKENS,
  PROVIDER_KEY,
} from './constants.js';
import {
  buildSkeleton,
  classifyLlmError,
  decideCall,
  fitToBudget,
  groundNarrative,
  toLogRecord,
  toTour,
  toView,
} from './helpers.js';
import { buildOnboardingMessages, loadOnboardingSystem } from './prompt.js';
import { OnboardingRepository } from './repository.js';
import type { GenerationOutcome, IndexSummary, OnboardingFacts, Skeleton } from './types.js';

/** The logger of the request pipeline, as far as a generation needs it. */
export interface OnboardingLogger {
  info(record: object, message: string): void;
  error(record: object, message: string): void;
}

/** A repo as this module needs it. */
interface RepoRef {
  id: string;
  fullName: string;
  clonePath: string | null;
}

/** Ranked rows read from the index: enough to cover the files of every chain. */
const RANKED_FETCH = 2000;
const FAILED_MESSAGE = 'The tour could not be generated. Try again.';

/**
 * Onboarding Tour (spec 2026-12-06). Code builds the five sections from the
 * index; the model is called at most once per generation and only adds text.
 * A generation runs in the background, in this process (single API instance).
 */
export class OnboardingService {
  private repo: OnboardingRepository;
  /** Generations in flight by repo id. */
  private static running = new Set<string>();
  /** The last generation of a repo that ended in a server error (EC-8). */
  private static lastError = new Map<string, string>();

  constructor(
    private container: Container,
    private logger: OnboardingLogger,
  ) {
    this.repo = new OnboardingRepository(container.db);
  }

  /** The page state. Reads only the stored row and the index state (NFR-4). */
  async view(workspaceId: string, repoId: string): Promise<OnboardingView> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const state = await this.container.repoIntel.getIndexState(repoId);
    if (!repo.clonePath || !state.hasState) return toView('unavailable', null, null);
    // Read the run state before the row: a run that ends meanwhile has stored its tour already.
    const generating = OnboardingService.running.has(repoId);
    const error = OnboardingService.lastError.get(repoId);
    const row = await this.repo.get(repoId);
    if (generating) return toView('generating', row, state.lastIndexedSha);
    if (error !== undefined) return toView('failed', row, state.lastIndexedSha, error);
    return toView(row ? 'ready' : 'none', row, state.lastIndexedSha);
  }

  /**
   * Start a generation and return at once. `done` settles when the run ends; it
   * never rejects (the route does not wait for it).
   */
  async start(
    workspaceId: string,
    repoId: string,
  ): Promise<{ accepted: OnboardingGenerateAccepted; done: Promise<void> }> {
    const repo = await this.requireRepo(workspaceId, repoId);
    const state = await this.container.repoIntel.getIndexState(repoId);
    if (!repo.clonePath || !state.hasState) {
      throw new AppError('onboarding_unavailable', 'The repository has no clone or index yet.', 409);
    }
    // No await between this check and the set: two requests cannot both pass.
    if (OnboardingService.running.has(repoId)) {
      throw new AppError('onboarding_running', 'A tour is already being generated for this repository.', 409);
    }
    OnboardingService.running.add(repoId);
    OnboardingService.lastError.delete(repoId);
    const done = this.run(workspaceId, repo);
    return { accepted: { state: 'generating' }, done };
  }

  private async run(workspaceId: string, repo: RepoRef): Promise<void> {
    const startedAt = Date.now();
    try {
      const { index, facts } = await this.readFacts(repo.id);
      const result = await this.generate(workspaceId, repo, index, facts);
      const tour = toTour(repo.id, index, result, new Date());
      try {
        await this.repo.upsert(repo.id, tour);
      } catch (err) {
        // The repository was deleted while the run was in flight (EC-9): no tour.
        if (!(await this.container.reposRepo.getById(workspaceId, repo.id))) return;
        throw err;
      }
      this.logger.info(toLogRecord(repo.fullName, result, Date.now() - startedAt), 'onboarding generation');
    } catch (err) {
      // Never the error text: it may carry provider or path details.
      OnboardingService.lastError.set(repo.id, FAILED_MESSAGE);
      this.logger.error(
        { repo: repo.fullName, error: err instanceof Error ? err.name : 'unknown' },
        'onboarding generation failed',
      );
    } finally {
      OnboardingService.running.delete(repo.id);
    }
  }

  /** Index summary (with its SHA at the start) and everything the tour is built from. */
  private async readFacts(repoId: string): Promise<{ index: IndexSummary; facts: OnboardingFacts }> {
    const intel = this.container.repoIntel;
    const state = await intel.getIndexState(repoId);
    const [ranked, chains, repoFacts] = await Promise.all([
      intel.getRankedFiles(repoId, RANKED_FETCH),
      intel.getCriticalPaths(repoId),
      intel.getRepoFacts(repoId),
    ]);
    const index: IndexSummary = {
      status: state.status,
      lastIndexedSha: state.lastIndexedSha,
      filesIndexed: state.filesIndexed,
      filesSkipped: state.filesSkipped,
      filesBounded: state.filesBounded,
      partialReason: state.partialReason ?? null,
    };
    return { index, facts: { index, ranked, chains, repo: repoFacts } };
  }

  private async generate(
    workspaceId: string,
    repo: RepoRef,
    index: IndexSummary,
    facts: OnboardingFacts,
  ): Promise<GenerationOutcome> {
    const skeleton = buildSkeleton(facts);
    const decision = decideCall(index, facts.ranked.length);
    if (!decision.call) return skeletonOutcome(skeleton, decision.reason, 0);

    const choice = await this.resolveModel(workspaceId);
    const model = `${choice.provider}/${choice.model}`;
    const key = await this.container.secrets.get(PROVIDER_KEY[choice.provider]);
    if (!key) return { ...skeletonOutcome(skeleton, 'llm_unavailable', 0), model };

    const system = await loadOnboardingSystem();
    const fitted = fitToBudget(facts, (text) => this.container.tokenizer.count(text), INPUT_TOKEN_BUDGET, system);
    const messages = await buildOnboardingMessages(repo.fullName, fitted.facts);
    const base = { ...skeletonOutcome(skeleton, null, 0), model, inputTokensEstimate: fitted.tokens };

    let llm: Awaited<ReturnType<Container['llm']>>;
    try {
      llm = await this.container.llm(choice.provider);
    } catch (err) {
      // No request was made: a missing key surfaces here, not at the call.
      return { ...base, outcome: 'skeleton', reason: classifyLlmError(err) };
    }

    const signal = AbortSignal.timeout(LLM_TIMEOUT_MS);
    try {
      const answer = await llm.completeStructured({
        model: choice.model,
        schema: OnboardingNarrative,
        schemaName: 'OnboardingNarrative',
        messages,
        temperature: LLM_TEMPERATURE,
        reasoning: LLM_REASONING,
        maxTokens: OUTPUT_MAX_TOKENS,
        timeoutMs: LLM_TIMEOUT_MS,
        maxRetries: 0,
        transportRetries: 0,
        signal,
      });
      const { sections, dropped } = groundNarrative(answer.data, skeleton, fitted.facts);
      return {
        ...base,
        outcome: 'narrative',
        reason: null,
        sections,
        itemsDropped: dropped,
        llmCalls: 1,
        model: `${choice.provider}/${answer.model || choice.model}`,
        tokensIn: answer.tokensIn,
        tokensOut: answer.tokensOut,
        costUsd: answer.costUsd ?? null,
        reasoningTokens: answer.reasoningTokens ?? null,
      };
    } catch (err) {
      return {
        ...base,
        outcome: 'skeleton',
        reason: classifyLlmError(err, signal),
        llmCalls: 1,
        ...usageOf(err),
      };
    }
  }

  /** The workspace's choice for the feature, else the registry default; never another provider. */
  private async resolveModel(workspaceId: string): Promise<FeatureModelChoice> {
    const override = await this.container.featureModelOverride(workspaceId, ONBOARDING_FEATURE_ID);
    if (override) return override;
    const def = FEATURE_MODELS.find((f) => f.id === ONBOARDING_FEATURE_ID);
    if (!def) throw new Error('FEATURE_MODELS has no onboarding entry');
    return { provider: def.defaultProvider, model: def.defaultModel };
  }

  private async requireRepo(workspaceId: string, repoId: string): Promise<RepoRef> {
    const repo = await this.container.reposRepo.getById(workspaceId, repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return repo;
  }
}

/** The usage of a paid call that failed the schema; nothing for any other error. */
function usageOf(err: unknown): Pick<GenerationOutcome, 'tokensIn' | 'tokensOut' | 'costUsd'> | null {
  const e = err as { code?: unknown; tokensIn?: unknown; tokensOut?: unknown; costUsd?: unknown } | null;
  if (e?.code !== 'structured_output_invalid') return null;
  if (typeof e.tokensIn !== 'number' || typeof e.tokensOut !== 'number') return null;
  return { tokensIn: e.tokensIn, tokensOut: e.tokensOut, costUsd: typeof e.costUsd === 'number' ? e.costUsd : null };
}

/** A tour made from the facts alone. */
function skeletonOutcome(
  sections: Skeleton,
  reason: OnboardingDegradedReason | null,
  llmCalls: 0 | 1,
): GenerationOutcome {
  return {
    outcome: reason === null ? 'narrative' : 'skeleton',
    reason,
    sections,
    itemsDropped: 0,
    llmCalls,
    model: null,
    tokensIn: null,
    tokensOut: null,
    costUsd: null,
    reasoningTokens: null,
    inputTokensEstimate: null,
  };
}
