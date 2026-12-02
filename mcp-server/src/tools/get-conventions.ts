import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { isResolveError, resolveRepoId } from '../core/resolve.js';
import type { DevDigestApi } from '../core/ports.js';
import { compactConvention, toolError, toolOk, withToolErrors } from '../format.js';

export function registerGetConventions(server: McpServer, api: DevDigestApi, apiUrl: string): void {
  server.registerTool(
    'devdigest_get_conventions',
    {
      title: 'Get repository conventions',
      description:
        "Get the coding conventions extracted for a repository (rule, file, confidence, accepted). Use this to justify or check a finding against the repository's house rules.",
      inputSchema: {
        repo: z
          .string()
          .trim()
          .describe("Repository name or owner/name, e.g. 'octocat/hello'"),
      },
      outputSchema: {
        repo: z.string(),
        conventions: z.array(
          z.object({
            rule: z.string(),
            file: z.string(),
            confidence: z.number(),
            accepted: z.boolean(),
          }),
        ),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    ({ repo }) =>
      withToolErrors(apiUrl, async () => {
        const resolved = await resolveRepoId(api, repo);
        if (isResolveError(resolved)) return toolError(resolved.error);
        const list = await api.listConventions(resolved.repoId);
        return toolOk({
          repo: resolved.fullName,
          conventions: list.candidates.map(compactConvention),
        });
      }),
  );
}
