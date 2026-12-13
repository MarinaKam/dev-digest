import type { FindingRecord, ReviewRecord, RunSummary, Verdict } from '@devdigest/shared';
import type { DevDigestApi } from './ports.js';
import { isResolveError, resolveAgent, resolvePullId } from './resolve.js';
import { lookupRun } from './run-registry.js';

export type SeverityCounts = { critical: number; warning: number; suggestion: number };

/** One review, findings sorted most severe first. Paging and field trimming happen at the edge. */
export type ReviewView = {
  runId: string;
  agent: string | null;
  verdict: Verdict | null;
  score: number | null;
  total: number;
  counts: SeverityCounts;
  findings: FindingRecord[];
};

export type FindingsOutcome =
  | { ok: ReviewView }
  | { running: string }
  | { error: string };

/** Outcome of getFindings: repo + pr without agent yields one review per agent. */
export type GetFindingsOutcome = FindingsOutcome | { many: ReviewView[] };

export type FindingsInput = {
  runId?: string | undefined;
  repo?: string | undefined;
  pr?: number | undefined;
  agent?: string | undefined;
};

const SEVERITY_RANK: Record<string, number> = { CRITICAL: 0, WARNING: 1, SUGGESTION: 2 };
const MAX_ERROR_CHARS = 300;

/** Newest review first; summary records are skipped. */
export function pickReview(
  reviews: ReviewRecord[],
  opts: { runId?: string | undefined; agentId?: string | undefined },
): ReviewRecord | undefined {
  return reviews
    .filter((r) => r.kind === 'review')
    .filter((r) => (opts.runId ? r.run_id === opts.runId : true))
    .filter((r) => (opts.agentId ? r.agent_id === opts.agentId : true))
    .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
}

/** Newest completed review of each agent, newest first. Reviews without an agent id stand alone. */
export function pickLatestPerAgent(reviews: ReviewRecord[]): ReviewRecord[] {
  const newestFirst = reviews
    .filter((r) => r.kind === 'review')
    .sort((a, b) => b.created_at.localeCompare(a.created_at));
  const seen = new Set<string>();
  return newestFirst.filter((r) => {
    const key = r.agent_id ?? `run:${r.run_id ?? r.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function sortFindings(findings: FindingRecord[]): FindingRecord[] {
  return [...findings].sort(
    (a, b) =>
      (SEVERITY_RANK[a.severity] ?? 3) - (SEVERITY_RANK[b.severity] ?? 3) ||
      a.file.localeCompare(b.file) ||
      a.start_line - b.start_line,
  );
}

export function countBySeverity(findings: FindingRecord[]): SeverityCounts {
  const count = (severity: string) => findings.filter((f) => f.severity === severity).length;
  return { critical: count('CRITICAL'), warning: count('WARNING'), suggestion: count('SUGGESTION') };
}

export function page<T>(items: T[], offset: number, limit: number): T[] {
  return items.slice(offset, offset + limit);
}

export function toReviewView(review: ReviewRecord): ReviewView {
  const findings = sortFindings(review.findings);
  return {
    runId: review.run_id ?? '',
    agent: review.agent_name ?? null,
    verdict: review.verdict,
    score: review.score,
    total: findings.length,
    counts: countBySeverity(findings),
    findings,
  };
}

export function runFailureText(run: RunSummary): string {
  const what = run.status === 'cancelled' ? 'was cancelled' : 'failed';
  const reason = (run.error ?? 'no error recorded').slice(0, MAX_ERROR_CHARS);
  return `Run ${run.run_id} ${what}: ${reason}. Run devdigest_run_agent_on_pr again or check the run in DevDigest.`;
}

const NO_REVIEW =
  'No completed review yet — run devdigest_run_agent_on_pr first, or wait and call devdigest_get_findings with the run_id.';

/** Reads the review of a PR, either of one known run, the newest of one agent, or the newest of every agent. */
export async function getFindings(
  api: DevDigestApi,
  input: FindingsInput,
): Promise<GetFindingsOutcome> {
  if (input.runId) return findByRun(api, input.runId);
  if (!input.repo || input.pr === undefined) {
    return { error: 'Provide either run_id, or repo + pr.' };
  }

  const pull = await resolvePullId(api, input.repo, input.pr);
  if (isResolveError(pull)) return pull;

  let agentId: string | undefined;
  if (input.agent) {
    const agent = await resolveAgent(api, input.agent);
    if (isResolveError(agent)) return agent;
    agentId = agent.agentId;
  }

  const reviews = await api.listReviews(pull.pullId);
  if (agentId) {
    const review = pickReview(reviews, { agentId });
    if (review) return { ok: toReviewView(review) };
  } else {
    const latest = pickLatestPerAgent(reviews);
    if (latest.length > 0) return { many: latest.map(toReviewView) };
  }

  const runs = await api.listRuns(pull.pullId);
  const active = runs.find(
    (r) => (agentId ? r.agent_id === agentId : true) && (r.status === 'running' || r.status === null),
  );
  return active ? { running: active.run_id } : { error: NO_REVIEW };
}

async function findByRun(api: DevDigestApi, runId: string): Promise<FindingsOutcome> {
  const known = lookupRun(runId);
  if (!known) {
    return {
      error: `Run '${runId}' is not known to this DevDigest MCP session. Pass repo and pr (and optionally agent) to get the latest review.`,
    };
  }
  const runs = await api.listRuns(known.pullId);
  const run = runs.find((r) => r.run_id === runId);
  if (!run) {
    return { error: `Run ${runId} no longer exists in DevDigest. Run devdigest_run_agent_on_pr again.` };
  }
  if (run.status === 'failed' || run.status === 'cancelled') return { error: runFailureText(run) };
  if (run.status !== 'done') return { running: runId };

  const review = pickReview(await api.listReviews(known.pullId), { runId });
  return review
    ? { ok: toReviewView(review) }
    : { error: `Run ${runId} is done but its review was not found. ${NO_REVIEW}` };
}
