import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { toolOk } from '../format.js';

const MESSAGE = 'Blast radius not yet available — proceed without it, note the limitation.';

/** Honest stub: no HTTP route exists yet, so it returns no data and never fails. */
export function registerGetBlastRadius(server: McpServer): void {
  server.registerTool(
    'devdigest_get_blast_radius',
    {
      title: 'Get blast radius (stub)',
      description:
        'STUB — not yet implemented. Do not rely on this and do not block your report on it; note the limitation and continue.',
      inputSchema: {
        repo: z.string().trim().optional().describe('Ignored. Repository as owner/name.'),
        pr: z.number().int().positive().optional().describe('Ignored. Pull request number.'),
      },
      outputSchema: {
        status: z.literal('not_implemented'),
        message: z.string(),
      },
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
    },
    async () => toolOk({ status: 'not_implemented', message: MESSAGE }),
  );
}
