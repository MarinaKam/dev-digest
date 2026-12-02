import {
  type FindingsOutcome,
  pickReview,
  runFailureText,
  toReviewView,
} from './findings.js';
import type { DevDigestApi } from './ports.js';
import { rememberRun } from './run-registry.js';

export type RunReviewTarget = {
  repoId: string;
  fullName: string;
  pullId: string;
  agentId: string;
};

export type RunReviewTiming = {
  pollIntervalMs: number;
  runTimeoutMs: number;
  sleep: (ms: number) => Promise<void>;
};

/**
 * Starts one review (a single trigger, never retried), polls the run until it is
 * done, and returns its review. After `runTimeoutMs` it returns the run id and
 * leaves the run going. Only `done` is success; a null or unknown status is still running.
 */
export async function runReviewAndWait(
  api: DevDigestApi,
  target: RunReviewTarget,
  timing: RunReviewTiming,
): Promise<FindingsOutcome> {
  const started = await api.triggerReview(target.pullId, target.agentId);
  const runId = started.runs[0]?.run_id;
  if (!runId) {
    return { error: 'DevDigest did not start a run for this agent. Check the agent with devdigest_list_agents and retry.' };
  }
  rememberRun(runId, {
    repoId: target.repoId,
    pullId: target.pullId,
    fullName: target.fullName,
  });

  // The run is started and paid for. From here a thrown error must not reach the
  // generic "retry" message: a retry would start a second run. Hand back the run id
  // so the caller reads the result with devdigest_get_findings instead.
  try {
    return await pollUntilDone(api, target, timing, runId);
  } catch {
    return { running: runId };
  }
}

async function pollUntilDone(
  api: DevDigestApi,
  target: RunReviewTarget,
  timing: RunReviewTiming,
  runId: string,
): Promise<FindingsOutcome> {
  const deadline = Date.now() + timing.runTimeoutMs;
  while (Date.now() < deadline) {
    await timing.sleep(timing.pollIntervalMs);
    const run = (await api.listRuns(target.pullId)).find((r) => r.run_id === runId);
    if (!run) {
      return { error: `Run ${runId} no longer exists in DevDigest. Run devdigest_run_agent_on_pr again.` };
    }
    if (run.status === 'failed' || run.status === 'cancelled') {
      return { error: runFailureText(run) };
    }
    if (run.status === 'done') {
      const review = pickReview(await api.listReviews(target.pullId), { runId });
      return review
        ? { ok: toReviewView(review) }
        : { error: `Run ${runId} is done but its review was not found. Call devdigest_get_findings with repo and pr.` };
    }
  }
  return { running: runId };
}
