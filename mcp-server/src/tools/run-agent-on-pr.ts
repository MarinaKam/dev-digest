import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { DevDigestApi } from '../core/ports.js';
import { isResolveError, resolveAgent, resolvePullId } from '../core/resolve.js';
import { runReviewAndWait, type RunReviewTiming } from '../core/run-review.js';
import {
  FINDINGS_DEFAULT_LIMIT,
  compactFinding,
  toolError,
  toolOk,
  withToolErrors,
} from '../format.js';

export function registerRunAgentOnPr(
  server: McpServer,
  api: DevDigestApi,
  apiUrl: string,
  timing: RunReviewTiming,
): void {
  server.registerTool(
    'devdigest_run_agent_on_pr',
    {
      title: 'Run a reviewer agent on a PR',
      description:
        "Run one DevDigest reviewer agent on one pull request in a single call that triggers the review, waits for it and returns the verdict and findings — you do not need to poll. Requires a valid agent id from devdigest_list_agents — do not guess it. If the review takes longer than ~2 min it returns {status:'running', run_id}; call devdigest_get_findings with that run_id later.",
      inputSchema: {
        repo: z
          .string()
          .trim()
          .describe('Repository as owner/name (e.g. octocat/hello), or just the name if unambiguous.'),
        pr: z
          .number()
          .int()
          .positive()
          .describe('Pull request number (e.g. 42), not an internal id.'),
        agent: z
          .string()
          .trim()
          .describe('Agent id from devdigest_list_agents. Do not guess — list agents first.'),
      },
      outputSchema: {
        status: z.enum(['done', 'running']),
        run_id: z.string(),
        verdict: z.string().nullable().optional(),
        score: z.number().nullable().optional(),
        total: z.number().optional(),
        findings: z.array(z.record(z.string(), z.unknown())).optional(),
        counts: z
          .object({ critical: z.number(), warning: z.number(), suggestion: z.number() })
          .optional(),
      },
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
    },
    ({ repo, pr, agent }) =>
      withToolErrors(apiUrl, async () => {
        // Resolve both before the trigger: a bad argument must never start a run.
        const pull = await resolvePullId(api, repo, pr);
        if (isResolveError(pull)) return toolError(pull.error);
        const resolvedAgent = await resolveAgent(api, agent);
        if (isResolveError(resolvedAgent)) return toolError(resolvedAgent.error);

        const outcome = await runReviewAndWait(
          api,
          { ...pull, agentId: resolvedAgent.agentId },
          timing,
        );
        if ('error' in outcome) return toolError(outcome.error);
        if ('running' in outcome) return toolOk({ status: 'running', run_id: outcome.running });

        const view = outcome.ok;
        return toolOk({
          status: 'done',
          run_id: view.runId,
          verdict: view.verdict,
          score: view.score,
          total: view.total,
          findings: view.findings
            .slice(0, FINDINGS_DEFAULT_LIMIT.detailed)
            .map((f) => compactFinding(f, 'concise')),
          counts: view.counts,
        });
      }),
  );
}
