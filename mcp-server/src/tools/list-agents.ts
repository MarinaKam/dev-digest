import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { DevDigestApi } from '../core/ports.js';
import { compactAgent, toolOk, withToolErrors } from '../format.js';

export function registerListAgents(server: McpServer, api: DevDigestApi, apiUrl: string): void {
  server.registerTool(
    'devdigest_list_agents',
    {
      title: 'List reviewer agents',
      description:
        'List configured reviewer agents. Call this first to obtain a valid agent id for devdigest_run_agent_on_pr — do not guess agent names.',
      outputSchema: {
        agents: z.array(
          z.object({
            id: z.string(),
            name: z.string(),
            enabled: z.boolean(),
            model: z.string(),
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
    () =>
      withToolErrors(apiUrl, async () => {
        const agents = await api.listAgents();
        return toolOk({ agents: agents.map(compactAgent) });
      }),
  );
}
