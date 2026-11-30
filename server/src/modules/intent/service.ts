import { FEATURE_MODELS, Intent } from '@devdigest/shared';
import type {
  FeatureModelChoice,
  IntentContext,
  PrIntentReport,
  UnifiedDiff,
} from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { ExternalServiceError, NotFoundError } from '../../platform/errors.js';
import { loadDiff } from '../_shared/diff-loader.js';
import type { Logger } from '../_shared/logger.js';
import { CLASSIFIER_TEMPERATURE } from './constants.js';
import { computeTokenSavings, deriveConfidence, parseLinkedRefs, toIntentReport } from './helpers.js';
import { buildClassifierMessages } from './prompt.js';
import { resolveSources } from './sources.js';
import type { IntentComputeLog, IntentPullInput } from './types.js';

const CLASSIFY_TIMEOUT_MS = 60_000;

/** The pull request fields the service reads (structural: no other module's type). */
interface IntentPull extends IntentPullInput {
  id: string;
  base: string;
  headSha: string;
}

interface IntentRepo {
  owner: string;
  name: string;
}

/** What a run log offers (the run executor's `RunLogger` satisfies it). */
interface RunLogLike {
  info(msg: string, data?: unknown): void;
}

/** The logged record. `costUsd` is null when the provider reported no cost. */
type ClassifiedLog = Omit<IntentComputeLog, 'costUsd'> & {
  /** The run id from a run, otherwise the request id: ties the record to its source. */
  correlationId: string;
  costUsd: number | null;
};

export class IntentService {
  private readonly inflight = new Map<string, Promise<PrIntentReport>>();

  constructor(private readonly container: Container) {}

  /** The stored intent, or one classification when none exists yet. */
  async get(
    workspaceId: string,
    prId: string,
    log: Logger,
    correlationId: string,
  ): Promise<PrIntentReport> {
    const { pull, repo } = await this.resolve(workspaceId, prId);
    const stored = await this.container.reviewRepo.getIntent(pull.id);
    if (stored) return toIntentReport(pull.id, stored.intent, stored.context);
    return this.computeOnce(workspaceId, pull, repo, undefined, log, correlationId);
  }

  /** Classify again and replace the stored intent. */
  async recompute(
    workspaceId: string,
    prId: string,
    log: Logger,
    correlationId: string,
  ): Promise<PrIntentReport> {
    const { pull, repo } = await this.resolve(workspaceId, prId);
    return this.computeOnce(workspaceId, pull, repo, undefined, log, correlationId);
  }

  /**
   * The intent for a review run: the stored one, or a fresh classification
   * that reuses the diff the run already loaded. Never throws: a failure is
   * written to the run log and the run goes on without an intent.
   */
  async ensureForRun(
    workspaceId: string,
    pull: IntentPull,
    repo: IntentRepo,
    diff: UnifiedDiff,
    runLog: RunLogLike,
    correlationId: string,
  ): Promise<Intent | undefined> {
    try {
      const owned = await this.container.reviewRepo.getPull(workspaceId, pull.id);
      if (!owned) throw new NotFoundError('Pull request not found');
      const stored = await this.container.reviewRepo.getIntent(pull.id);
      if (stored) {
        runLog.info(
          `Intent loaded from cache (confidence ${stored.context.confidence}, ${stored.intent.in_scope.length} in scope, ${stored.intent.out_of_scope.length} out of scope)`,
        );
        return stored.intent;
      }
      const choice = await this.resolveModel(workspaceId);
      const report = await this.computeOnce(workspaceId, pull, repo, diff, asLogger(runLog), correlationId);
      const available = report.sources.filter((s) => s.status === 'used').length;
      runLog.info(
        `Intent ready (${choice.provider}/${choice.model}, confidence ${report.confidence}, ${report.in_scope.length} in scope, ${report.out_of_scope.length} out of scope, sources ${available}/${report.sources.length} available)`,
      );
      return { intent: report.intent, in_scope: report.in_scope, out_of_scope: report.out_of_scope };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      runLog.info(`Intent unavailable — ${reason}`);
      return undefined;
    }
  }

  private async resolve(
    workspaceId: string,
    prId: string,
  ): Promise<{ pull: IntentPull; repo: IntentRepo }> {
    const pull = await this.container.reviewRepo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repo = await this.container.reviewRepo.getRepo(pull.repoId);
    if (!repo) throw new NotFoundError('Repository not found');
    return { pull, repo };
  }

  /** One classification per PR at a time; concurrent callers share the promise. */
  private computeOnce(
    workspaceId: string,
    pull: IntentPull,
    repo: IntentRepo,
    diff: UnifiedDiff | undefined,
    log: Logger,
    correlationId: string,
  ): Promise<PrIntentReport> {
    const running = this.inflight.get(pull.id);
    if (running) return running;
    const promise = this.compute(workspaceId, pull, repo, diff, log, correlationId).finally(() => {
      this.inflight.delete(pull.id);
    });
    this.inflight.set(pull.id, promise);
    return promise;
  }

  private async resolveModel(workspaceId: string): Promise<FeatureModelChoice> {
    const override = await this.container.featureModelOverride(workspaceId, 'review_intent');
    if (override) return override;
    const def = FEATURE_MODELS.find((m) => m.id === 'review_intent');
    if (!def) throw new Error('review_intent is missing from FEATURE_MODELS');
    return { provider: def.defaultProvider, model: def.defaultModel };
  }

  private async compute(
    workspaceId: string,
    pull: IntentPull,
    repo: IntentRepo,
    given: UnifiedDiff | undefined,
    log: Logger,
    correlationId: string,
  ): Promise<PrIntentReport> {
    const started = Date.now();
    const choice = await this.resolveModel(workspaceId);
    const diff = given ?? (await loadDiff(this.container, pull, repo));

    const refs = parseLinkedRefs(pull.body, repo);
    const sources = await resolveSources(this.container, repo, refs);
    const messages = buildClassifierMessages({ pull, files: diff.files, sources });

    const { tokenizer } = this.container;
    const fullDiffTokens = tokenizer.count(diff.raw);
    const inputTokens = tokenizer.count(messages.map((m) => m.content).join('\n'));
    const { savedTokens, savedPct } = computeTokenSavings(fullDiffTokens, inputTokens);

    const llm = await this.container.llm(choice.provider);
    let answer: Awaited<ReturnType<typeof llm.completeStructured<Intent>>>;
    try {
      answer = await llm.completeStructured({
        model: choice.model,
        schema: Intent,
        schemaName: 'Intent',
        messages,
        temperature: CLASSIFIER_TEMPERATURE,
        signal: AbortSignal.timeout(CLASSIFY_TIMEOUT_MS),
      });
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new ExternalServiceError(
        `The intent model call failed (${choice.provider}/${choice.model}): ${reason}`,
      );
    }

    const context: IntentContext = {
      confidence: deriveConfidence(pull.body, sources),
      sources: sources.map(({ kind, ref, status, reason, bytes }) => ({ kind, ref, status, reason, bytes })),
    };
    await this.container.reviewRepo.upsertIntent(pull.id, answer.data, context);

    const record: ClassifiedLog = {
      correlationId,
      prId: pull.id,
      provider: choice.provider,
      model: answer.model,
      sources: context.sources,
      confidence: context.confidence,
      inputTokens,
      fullDiffTokens,
      savedTokens,
      savedPct,
      tokensIn: answer.tokensIn,
      tokensOut: answer.tokensOut,
      costUsd: answer.costUsd ?? null,
      durationMs: Date.now() - started,
    };
    log.info(record, 'intent: classified');

    return toIntentReport(pull.id, answer.data, context);
  }
}

/** Adapt a run log (`info(msg, data)`) to the pino-style logger the service writes to. */
function asLogger(runLog: RunLogLike): Logger {
  const write = (obj: unknown, msg?: string) => runLog.info(msg ?? '', obj);
  return { info: write, warn: write, error: write, debug: () => {} };
}
