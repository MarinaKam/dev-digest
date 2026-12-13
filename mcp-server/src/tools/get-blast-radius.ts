import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { BlastRadius } from '@devdigest/shared';
import { z } from 'zod';
import { isResolveError, resolvePullId } from '../core/resolve.js';
import type { DevDigestApi } from '../core/ports.js';
import { toolError, toolOk, withToolErrors } from '../format.js';

// Local Zod shape (the package's own `zod`), mirroring `BlastRadius` from
// server/src/vendor/shared/contracts/brief.ts. Importing the shared Zod value would pull a
// second Zod copy next to the SDK's; the type checks below fail `pnpm typecheck` on drift.
const prHistoryItem = z.object({
  pr_number: z.number().int(),
  title: z.string(),
  merged_at: z.string(),
  author: z.string(),
  files_overlap: z.array(z.string()),
  notes: z.string(),
});

const blastCaller = z.object({
  name: z.string(),
  file: z.string(),
  line: z.number().int(),
  endpoints: z.array(z.string()),
  crons: z.array(z.string()),
});

const outputShape = {
  changed_symbols: z.array(z.object({ name: z.string(), file: z.string(), kind: z.string() })),
  downstream: z.array(
    z.object({
      symbol: z.string(),
      callers: z.array(blastCaller),
      endpoints_affected: z.array(z.string()),
      crons_affected: z.array(z.string()),
    }),
  ),
  summary: z.string(),
  degraded: z.boolean(),
  reason: z
    .enum(['flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data', 'read_error'])
    .nullable(),
  index_status: z.enum(['full', 'partial', 'degraded', 'failed']),
  indexed_sha: z.string().nullable(),
  history: z.array(prHistoryItem),
  limits: z.object({ max_callers_per_symbol: z.number().int(), bfs_depth: z.number().int() }),
};

// Two-way assignability: a field added, removed or retyped in `BlastRadius` breaks typecheck.
type LocalBlast = z.infer<z.ZodObject<typeof outputShape>>;
const _localToContract = (value: LocalBlast): BlastRadius => value;
const _contractToLocal = (value: BlastRadius): LocalBlast => value;
void _localToContract;
void _contractToLocal;

export function registerGetBlastRadius(server: McpServer, api: DevDigestApi, apiUrl: string): void {
  server.registerTool(
    'devdigest_get_blast_radius',
    {
      title: 'Get blast radius',
      description:
        "Get the blast radius of a pull request from the DevDigest code index: changed symbols, their callers as file:line, the HTTP endpoints and crons in those callers' files, and prior PRs touching the same files. Call it before judging how risky a change is to merge; it reads a precomputed index, calls no model, and says `degraded` with a reason when the index is incomplete.",
      inputSchema: {
        repo: z
          .string()
          .trim()
          .describe("Repository name or owner/name, e.g. 'octocat/hello'"),
        pr: z.number().int().positive().describe('Pull request number'),
      },
      outputSchema: outputShape,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    ({ repo, pr }) =>
      withToolErrors(
        apiUrl,
        async () => {
          const resolved = await resolvePullId(api, repo, pr);
          if (isResolveError(resolved)) return toolError(resolved.error);
          const blast = await api.getBlastRadius(resolved.pullId);
          return toolOk(blast);
        },
        {
          notFound: `DevDigest has no pull request #${pr} in ${repo}. Pass repo as owner/name and a PR number DevDigest lists (open the repo in DevDigest to sync its PRs), then retry.`,
        },
      ),
  );
}
