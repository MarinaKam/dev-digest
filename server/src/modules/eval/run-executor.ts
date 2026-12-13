/**
 * Runs one eval run in the background, in this process (D-P10). Everything it
 * sends comes from the stored snapshot of the run (AC-22): the live agent, skills
 * and cases are never read. No retry of a trial (NFR-2), no `container.jobs`.
 */
import { parseUnifiedDiff, reviewPullRequest } from '@devdigest/reviewer-core';
import type { EvalSnapshotCase, EvalTrialResult, LLMProvider, Provider } from '@devdigest/shared';
import { redactSecrets } from '../_shared/redact.js';
import { oneLine } from '../_shared/one-line.js';
import { evalTaskLine, usageOfFailure } from '../_shared/review-task.js';
import type { Logger } from '../_shared/logger.js';
import { EVAL_CONCURRENCY } from './constants.js';
import { endOfRunLog, mapPool, stripUnstorable, sumCost } from './helpers.js';
import { labelFinding, runMetrics, runStatus, scoreTrial, type ScoredTrial } from './scoring.js';
import type { EvalRunFinish, EvalRunRecord, EvalRunSnapshot, EvalRunStore } from './types.js';

export interface EvalRunExecutorDeps {
  store: EvalRunStore;
  /** Resolves the provider of the snapshot; throws when it is not configured. */
  llm: (provider: Provider) => Promise<LLMProvider>;
  logger?: Logger;
}

/** One finished trial and whether a model call was made for it (D-P11). */
interface Trial {
  result: EvalTrialResult;
  type: EvalSnapshotCase['expectation']['type'];
  called: boolean;
}

/** Shared by the pool workers: once set, no further trial starts. */
interface RunState {
  /** The run is gone or ended: stop quietly. */
  gone: boolean;
  /** A storage error: stop and end the run as failed. */
  broken: unknown;
  trials: Trial[];
  /** Trials that made a model call but whose result was not stored. */
  unstored: Trial[];
}

class StopTrial extends Error {}

const reasonOf = (err: unknown): string => oneLine(redactSecrets(stripUnstorable(err instanceof Error ? err.message : String(err))));

export class EvalRunExecutor {
  constructor(private deps: EvalRunExecutorDeps) {}

  /** Never rejects for a run-level reason; a rejection means the store failed twice. */
  async execute(runId: string): Promise<void> {
    const { store, logger } = this.deps;
    const startedAt = Date.now();
    let snapshot: EvalRunSnapshot | null;
    try {
      snapshot = await store.runSnapshot(runId);
    } catch (err) {
      // Nothing ran: try once to leave the run `failed`, so it does not block the agent.
      await this.failUnread(runId, err, Date.now() - startedAt);
      return;
    }
    if (!snapshot) return;

    const state: RunState = { gone: false, broken: undefined, trials: [], unstored: [] };
    let failure: unknown;
    try {
      await this.runTrials(snapshot, state);
    } catch (err) {
      failure = err;
    }
    if (state.gone) return;

    const error = failure ?? state.broken;
    const finish = this.finishOf(snapshot, state.trials, state.unstored, Date.now() - startedAt, error);
    if (!(await this.finishOnce(runId, finish))) return;
    const answered = state.trials.filter((t) => t.result.status === 'answered').length;
    const record: EvalRunRecord = {
      ...finish,
      id: runId,
      agentId: snapshot.agentId,
      agentName: '',
      agentVersion: 0,
      provider: snapshot.provider,
      model: snapshot.model,
      datasetVersion: snapshot.datasetVersion,
      trials: snapshot.trials,
      startedAt: new Date(startedAt),
      trialsFinished: state.trials.length,
      trialsTotal: snapshot.cases.length * snapshot.trials,
      casesTotal: snapshot.cases.length,
    };
    logger?.info(endOfRunLog(record, { answered, failed: state.trials.length - answered }), 'eval: run finished');
  }

  /**
   * `finishRun` with one retry: a run left `running` blocks its agent until a
   * restart. Returns false (after one error log) when both attempts throw.
   */
  private async finishOnce(runId: string, finish: EvalRunFinish): Promise<boolean> {
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        await this.deps.store.finishRun(runId, finish);
        return true;
      } catch (err) {
        if (attempt === 2) {
          this.deps.logger?.error({ run_id: runId, err: reasonOf(err) }, 'eval: run could not be finished');
        }
      }
    }
    return false;
  }

  private async failUnread(runId: string, err: unknown, durationMs: number): Promise<void> {
    const finish: EvalRunFinish = {
      ...runMetrics([]),
      status: 'failed',
      error: reasonOf(err),
      durationMs,
      tokensIn: 0,
      tokensOut: 0,
      costUsd: null,
      costComplete: true,
    };
    if (!(await this.finishOnce(runId, finish))) return;
    // The snapshot was unreadable: the agent is unknown (empty id), every count is zero.
    const record: EvalRunRecord = {
      ...finish,
      id: runId,
      agentId: '',
      agentName: '',
      agentVersion: 0,
      provider: 'openai',
      model: '',
      datasetVersion: 0,
      trials: 0,
      startedAt: new Date(Date.now() - durationMs),
      trialsFinished: 0,
      trialsTotal: 0,
      casesTotal: 0,
    };
    this.deps.logger?.info(endOfRunLog(record, { answered: 0, failed: 0 }), 'eval: run finished');
  }

  private async runTrials(snapshot: EvalRunSnapshot, state: RunState): Promise<void> {
    const llm = await this.deps.llm(snapshot.provider);
    // Trial-major order: trial 1 of every case, then trial 2 (D-P10).
    const tasks: { snapshotCase: EvalSnapshotCase; trial: number }[] = [];
    for (let trial = 1; trial <= snapshot.trials; trial++) {
      for (const snapshotCase of snapshot.cases) tasks.push({ snapshotCase, trial });
    }
    const stopped = (): boolean => state.gone || state.broken !== undefined;
    await mapPool(tasks, EVAL_CONCURRENCY, async ({ snapshotCase, trial }) => {
      let done: Trial | undefined;
      try {
        if (stopped()) return;
        if (!(await this.deps.store.runIsActive(snapshot.runId))) {
          state.gone = true;
          return;
        }
        done = await this.runTrial(snapshot, llm, snapshotCase, trial, stopped);
        if (stopped()) {
          if (done.called) state.unstored.push(done);
          return;
        }
        if (!(await this.deps.store.saveResult(snapshot.runId, done.result))) {
          state.gone = true;
          return;
        }
        state.trials.push(done);
      } catch (err) {
        // A paid call whose result was not stored still counts in tokens and cost.
        if (done?.called && !state.trials.includes(done)) state.unstored.push(done);
        if (state.broken === undefined) state.broken = err;
      }
    });
  }

  private async runTrial(
    snapshot: EvalRunSnapshot,
    llm: LLMProvider,
    snapshotCase: EvalSnapshotCase,
    trial: number,
    stopped: () => boolean,
  ): Promise<Trial> {
    const started = Date.now();
    const { expectation } = snapshotCase;
    let called = false;
    try {
      const diff = parseUnifiedDiff(snapshotCase.input_diff);
      called = true;
      const outcome = await reviewPullRequest({
        systemPrompt: snapshot.config.system_prompt,
        model: snapshot.model,
        diff,
        llm,
        strategy: snapshot.config.strategy,
        ...(snapshot.config.skills.length > 0 ? { skills: snapshot.config.skills } : {}),
        ...(snapshotCase.input_meta.body ? { prDescription: snapshotCase.input_meta.body } : {}),
        task: evalTaskLine(snapshotCase.input_meta.title),
        checkCancelled: () => {
          if (stopped()) throw new StopTrial('stopped');
        },
      });
      const findings = outcome.review.findings;
      const labels = findings.map((f) => labelFinding(f, expectation));
      return {
        type: expectation.type,
        called,
        result: {
          case_id: snapshotCase.id,
          trial,
          status: 'answered',
          error: null,
          pass: scoreTrial(labels, expectation),
          kept: stripUnstorable(findings.map((finding, i) => ({ finding, label: labels[i] ?? 'unlabelled' }))),
          dropped: stripUnstorable(outcome.dropped),
          duration_ms: Date.now() - started,
          tokens_in: outcome.tokensIn,
          tokens_out: outcome.tokensOut,
          cost_usd: outcome.costUsd ?? null,
        },
      };
    } catch (err) {
      const usage = usageOfFailure(err);
      return {
        type: expectation.type,
        called,
        result: {
          case_id: snapshotCase.id,
          trial,
          status: 'error',
          error: reasonOf(err),
          pass: null,
          kept: [],
          dropped: [],
          duration_ms: Date.now() - started,
          tokens_in: usage?.tokensIn ?? 0,
          tokens_out: usage?.tokensOut ?? 0,
          cost_usd: usage?.costUsd ?? null,
        },
      };
    }
  }

  /** The end state: status by AC-28, metrics and cost by D-P11 / D-P12. */
  private finishOf(snapshot: EvalRunSnapshot, trials: Trial[], unstored: Trial[], durationMs: number, error: unknown): EvalRunFinish {
    const total = snapshot.cases.length * snapshot.trials;
    const answered = trials.filter((t) => t.result.status === 'answered').length;
    const scored: ScoredTrial[] = trials.map((t) => ({
      caseId: t.result.case_id,
      trial: t.result.trial,
      type: t.type,
      status: t.result.status,
      pass: t.result.pass,
      labels: t.result.kept.map((k) => k.label),
      dropped: t.result.dropped.length,
    }));
    const paid = [...trials, ...unstored].filter((t) => t.called);
    const cost = sumCost(paid.map((t) => t.result.cost_usd));
    const status = error === undefined ? runStatus(answered, total) : 'failed';
    const firstError = trials.find((t) => t.result.error)?.result.error ?? null;
    const reason =
      error !== undefined ? reasonOf(error) : status === 'failed' ? (firstError ?? 'no trial was answered') : null;
    // D-P12: a failed run carries no metrics.
    const metrics = status === 'failed' ? runMetrics([]) : runMetrics(scored);
    return {
      ...metrics,
      status,
      error: reason,
      durationMs,
      tokensIn: [...trials, ...unstored].reduce((n, t) => n + t.result.tokens_in, 0),
      tokensOut: [...trials, ...unstored].reduce((n, t) => n + t.result.tokens_out, 0),
      costUsd: cost.cost_usd,
      costComplete: cost.cost_complete && unstored.length === 0,
    };
  }
}
