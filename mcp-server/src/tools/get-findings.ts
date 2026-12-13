import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getFindings } from '../core/findings.js';
import type { DevDigestApi } from '../core/ports.js';
import {
  FINDINGS_DEFAULT_LIMIT,
  FINDINGS_MAX_LIMIT,
  reviewOutput,
  reviewsOutput,
  toolError,
  toolOk,
  withToolErrors,
} from '../format.js';

const counts = z.object({ critical: z.number(), warning: z.number(), suggestion: z.number() });

export function registerGetFindings(server: McpServer, api: DevDigestApi, apiUrl: string): void {
  server.registerTool(
    'devdigest_get_findings',
    {
      title: 'Get review findings',
      description:
        "Get the verdict and findings of already-completed review runs. Provide either run_id (that one run), or repo + pr: without agent, returns the latest review of EVERY agent that reviewed the PR (one entry per agent in reviews[], top-level counts summed across agents); with agent, only that agent's latest review. Defaults to a concise summary (top findings + counts by severity); pass response_format:'detailed' for full fields, and use offset/limit to page through findings (applied per review).",
      inputSchema: {
        run_id: z
          .string()
          .trim()
          .optional()
          .describe('Run id from devdigest_run_agent_on_pr. Prefer this when you have it.'),
        repo: z
          .string()
          .trim()
          .optional()
          .describe(
            'Alternative to run_id: identify the PR by repo (owner/name) and pr number; without agent returns the latest review of every agent.',
          ),
        pr: z
          .number()
          .int()
          .positive()
          .optional()
          .describe(
            'Alternative to run_id: identify the PR by repo (owner/name) and pr number; without agent returns the latest review of every agent.',
          ),
        agent: z
          .string()
          .trim()
          .optional()
          .describe('Optional agent id or name: with repo + pr, return only the latest review of this agent. Without agent, the latest review of every agent is returned.'),
        response_format: z
          .enum(['concise', 'detailed'])
          .optional()
          .describe(
            'concise (default): severity, title, file:line, rationale. detailed: also suggestion, confidence, ids, line range.',
          ),
        offset: z
          .number()
          .int()
          .min(0)
          .optional()
          .describe('Pagination over findings; defaults keep the response small.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(FINDINGS_MAX_LIMIT)
          .optional()
          .describe('Pagination over findings; defaults keep the response small.'),
      },
      outputSchema: {
        status: z.literal('running').optional(),
        run_id: z.string().optional(),
        repo: z.string().optional(),
        pr: z.number().optional(),
        reviews: z.array(z.record(z.string(), z.unknown())).optional(),
        agent: z.string().nullable().optional(),
        verdict: z.string().nullable().optional(),
        score: z.number().nullable().optional(),
        total: z.number().optional(),
        returned: z.number().optional(),
        offset: z.number().optional(),
        counts: counts.optional(),
        findings: z.array(z.record(z.string(), z.unknown())).optional(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    (args) =>
      withToolErrors(apiUrl, async () => {
        const runId = args.run_id || undefined;
        const repo = args.repo || undefined;
        if (!runId && (!repo || args.pr === undefined)) {
          return toolError('Provide either run_id, or repo + pr.');
        }

        const outcome = await getFindings(api, { runId, repo, pr: args.pr, agent: args.agent || undefined });
        if ('error' in outcome) return toolError(outcome.error);
        if ('running' in outcome) return toolOk({ status: 'running', run_id: outcome.running });

        const mode = args.response_format ?? 'concise';
        const limit = args.limit ?? FINDINGS_DEFAULT_LIMIT[mode];
        if ('many' in outcome) {
          return toolOk(reviewsOutput(repo ?? '', args.pr ?? 0, outcome.many, mode, args.offset ?? 0, limit));
        }
        return toolOk(reviewOutput(outcome.ok, mode, args.offset ?? 0, limit));
      }),
  );
}
