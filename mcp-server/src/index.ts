import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from './config.js';
import { HttpDevDigestApi } from './http/client.js';
import { attachMcpLogger, log } from './log.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

const INSTRUCTIONS =
  "DevDigest: local AI pull-request review. Use these tools to list DevDigest reviewer agents, run an agent on a GitHub PR and read its grounded findings, read a repo's accepted coding conventions, and read a PR's blast radius (callers, endpoints, crons, prior PRs) from the code index.";

async function main(): Promise<void> {
  const api = new HttpDevDigestApi(config.apiUrl);
  const server = new McpServer(
    { name: 'devdigest', version: '0.1.0' },
    { instructions: INSTRUCTIONS, capabilities: { logging: {} } },
  );

  registerListAgents(server, api, config.apiUrl);
  registerRunAgentOnPr(server, api, config.apiUrl, {
    pollIntervalMs: config.pollIntervalMs,
    runTimeoutMs: config.runTimeoutMs,
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  });
  registerGetFindings(server, api, config.apiUrl);
  registerGetConventions(server, api, config.apiUrl);
  registerGetBlastRadius(server, api, config.apiUrl);

  // Forward logs to the client only once it has finished the handshake.
  server.server.oninitialized = () => {
    attachMcpLogger((level, text) => {
      server.server
        .sendLoggingMessage({ level, logger: 'devdigest', data: text })
        .catch(() => undefined);
    });
  };

  await server.connect(new StdioServerTransport());
  log.info('devdigest MCP server ready', { api: config.apiUrl });
}

main().catch((err: unknown) => {
  log.error('startup failed', { message: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
