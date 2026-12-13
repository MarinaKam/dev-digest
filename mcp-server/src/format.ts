import type { Agent, ConventionCandidate, Finding } from '@devdigest/shared';
import type { ReviewView } from './core/findings.js';
import { ApiError, ApiUnreachableError } from './http/client.js';
import { log } from './log.js';

/** Structural subset of the SDK's CallToolResult, so only `tools/` and `index.ts` import the SDK. */
export type ToolResult = {
  content: { type: 'text'; text: string }[];
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

export type ResponseFormat = 'concise' | 'detailed';

export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

export function toolOk(data: Record<string, unknown>): ToolResult {
  return { structuredContent: data, content: [{ type: 'text', text: JSON.stringify(data) }] };
}

export function toolError(text: string): ToolResult {
  return { isError: true, content: [{ type: 'text', text }] };
}

export function compactAgent(agent: Agent) {
  return { id: agent.id, name: agent.name, enabled: agent.enabled, model: agent.model };
}

export function compactConvention(c: ConventionCandidate) {
  return { rule: c.rule, file: c.evidence_path, confidence: c.confidence, accepted: c.accepted };
}

export function compactFinding(f: Finding, mode: ResponseFormat) {
  if (mode === 'concise') {
    return {
      severity: f.severity,
      title: f.title,
      file: f.file,
      line: f.start_line,
      rationale: truncate(f.rationale, 300),
    };
  }
  return {
    id: f.id,
    severity: f.severity,
    category: f.category,
    title: f.title,
    file: f.file,
    line: f.start_line,
    end_line: f.end_line,
    rationale: f.rationale,
    suggestion: f.suggestion ?? null,
    confidence: f.confidence,
  };
}

export const FINDINGS_DEFAULT_LIMIT: Record<ResponseFormat, number> = { concise: 10, detailed: 20 };
export const FINDINGS_MAX_LIMIT = 50;

/** One review as tool output: counts and total cover all findings, `findings` is one page. */
export function reviewOutput(
  view: ReviewView,
  mode: ResponseFormat,
  offset: number,
  limit: number,
) {
  const findings = view.findings.slice(offset, offset + limit).map((f) => compactFinding(f, mode));
  return {
    run_id: view.runId,
    agent: view.agent,
    verdict: view.verdict,
    score: view.score,
    total: view.total,
    returned: findings.length,
    offset,
    counts: view.counts,
    findings,
  };
}

/** Latest review of each agent: top-level counts/total are summed across agents; paging applies per review. */
export function reviewsOutput(
  repo: string,
  pr: number,
  views: ReviewView[],
  mode: ResponseFormat,
  offset: number,
  limit: number,
) {
  const counts = { critical: 0, warning: 0, suggestion: 0 };
  for (const v of views) {
    counts.critical += v.counts.critical;
    counts.warning += v.counts.warning;
    counts.suggestion += v.counts.suggestion;
  }
  return {
    repo,
    pr,
    total: views.reduce((sum, v) => sum + v.total, 0),
    counts,
    reviews: views.map((v) => reviewOutput(v, mode, offset, limit)),
  };
}

function apiErrorText(err: ApiError): string {
  if (err.status === 424) {
    return 'GitHub refuses this repository to the token configured in DevDigest. Fix the token in DevDigest Settings, then retry.';
  }
  if (err.status === 429) {
    return 'DevDigest allows 10 review starts per minute. Wait a minute, then call devdigest_run_agent_on_pr again.';
  }
  const message = truncate(err.message, 200);
  if (err.status === 404) {
    return `DevDigest API error 404 ${err.code}: ${message}. Check the repo, pr and agent values (devdigest_list_agents lists valid agent ids), then retry.`;
  }
  return `DevDigest API error ${err.status} ${err.code}: ${message}.`;
}

/** Turns anything thrown below a tool into an `isError` result that names the next step. */
export async function withToolErrors(
  apiUrl: string,
  fn: () => Promise<ToolResult>,
  opts?: { notFound?: string },
): Promise<ToolResult> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiUnreachableError) {
      log.error('api unreachable', { url: apiUrl });
      return toolError(`DevDigest API unreachable at ${apiUrl} — start it with ./scripts/dev.sh.`);
    }
    if (err instanceof ApiError) {
      log.error('api error', { status: err.status, code: err.code });
      if (err.status === 404 && opts?.notFound) return toolError(opts.notFound);
      return toolError(apiErrorText(err));
    }
    const message = err instanceof Error ? err.message : String(err);
    log.error('tool failed', { message });
    return toolError(`Unexpected error: ${truncate(message, 200)}. Retry once; if it persists check the DevDigest API logs.`);
  }
}
