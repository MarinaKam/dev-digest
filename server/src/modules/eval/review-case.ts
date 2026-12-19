/**
 * The review of one case, once: the part of an eval trial that both a run
 * (`EvalRunExecutor`) and a test run of an unsaved case (`EvalService`) share.
 * It never throws: a failure is a result with status `error`.
 */
import { parseUnifiedDiff, reviewPullRequest } from '@devdigest/reviewer-core';
import type { EvalRunConfig, EvalSnapshotCase, EvalTrialResult, LLMProvider } from '@devdigest/shared';
import { oneLine } from '../_shared/one-line.js';
import { redactSecrets } from '../_shared/redact.js';
import { evalTaskLine, usageOfFailure } from '../_shared/review-task.js';
import { stripUnstorable } from './helpers.js';
import { labelFinding, scoreTrial } from './scoring.js';

/** One finished trial and whether a model call was made for it (D-P11). */
export interface ReviewedTrial {
  result: EvalTrialResult;
  type: EvalSnapshotCase['expectation']['type'];
  called: boolean;
}

/** A failure as one redacted line that can be stored. */
export const reasonOf = (err: unknown): string =>
  oneLine(redactSecrets(stripUnstorable(err instanceof Error ? err.message : String(err))));

/** The result of a trial that ended with an error (tokens and cost of a paid failure are kept). */
export function errorResult(snapshotCase: EvalSnapshotCase, trial: number, started: number, err: unknown): EvalTrialResult {
  const usage = usageOfFailure(err);
  return {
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
  };
}

export interface ReviewCaseArgs {
  llm: LLMProvider;
  config: EvalRunConfig;
  model: string;
  snapshotCase: EvalSnapshotCase;
  trial: number;
  /** Throws a stop inside the engine's cancellation check when it returns true. */
  checkCancelled?: () => void;
}

export async function reviewCase({ llm, config, model, snapshotCase, trial, checkCancelled }: ReviewCaseArgs): Promise<ReviewedTrial> {
  const started = Date.now();
  const { expectation } = snapshotCase;
  let called = false;
  try {
    const diff = parseUnifiedDiff(snapshotCase.input_diff);
    called = true;
    const outcome = await reviewPullRequest({
      systemPrompt: config.system_prompt,
      model,
      diff,
      llm,
      strategy: config.strategy,
      ...(config.skills.length > 0 ? { skills: config.skills } : {}),
      ...(snapshotCase.input_meta.body ? { prDescription: snapshotCase.input_meta.body } : {}),
      task: evalTaskLine(snapshotCase.input_meta.title),
      ...(checkCancelled ? { checkCancelled } : {}),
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
    return { type: expectation.type, called, result: errorResult(snapshotCase, trial, started, err) };
  }
}
