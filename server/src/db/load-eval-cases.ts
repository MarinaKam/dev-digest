import 'dotenv/config';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { EvalCaseInput } from '@devdigest/shared';
import { createDb, type Db } from './client.js';
import * as t from './schema.js';
import { DEFAULT_WORKSPACE_NAME } from './seed.js';
import { loadConfig } from '../platform/config.js';
import { Container } from '../platform/container.js';
import { EvalService } from '../modules/eval/service.js';

const CASES_DIR = join(dirname(fileURLToPath(import.meta.url)), 'eval-cases');

/** The committed file: the agent it belongs to and its cases (`origin` is a note, not stored). */
const CuratedFile = z.object({
  agent: z.string().min(1),
  cases: z.array(EvalCaseInput.passthrough()).min(1),
});

export interface LoadEvalCasesResult {
  added: number;
  skipped: string[];
  datasetVersion: number;
}

/** `Security Reviewer` -> `security-reviewer.json`. */
export function curatedFileFor(agentName: string): string {
  const slug = agentName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return join(CASES_DIR, `${slug}.json`);
}

/**
 * Load the committed curated cases of `agentName` into the default workspace.
 * Throws, storing nothing, on a missing or invalid file, a file of another
 * agent, an unknown agent or an invalid case. Re-running adds nothing.
 * Never called at boot; only the `eval:load-cases` script runs it.
 */
export async function loadEvalCases(
  db: Db,
  agentName: string,
  file: string = curatedFileFor(agentName),
): Promise<LoadEvalCasesResult> {
  let raw: string;
  try {
    raw = await readFile(file, 'utf8');
  } catch {
    throw new Error(`Cases file not found: ${file}`);
  }
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new Error(`Cases file is not valid JSON: ${file}`);
  }
  const parsed = CuratedFile.safeParse(json);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(`Invalid cases file ${file}: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`.trim());
  }
  if (parsed.data.agent !== agentName) {
    throw new Error(`The file belongs to agent "${parsed.data.agent}", not "${agentName}"`);
  }

  const [ws] = await db.select().from(t.workspaces).where(eq(t.workspaces.name, DEFAULT_WORKSPACE_NAME));
  if (!ws) throw new Error('Default workspace not found; run the seed first');
  const [agent] = await db
    .select()
    .from(t.agents)
    .where(and(eq(t.agents.workspaceId, ws.id), eq(t.agents.name, agentName)));
  if (!agent) throw new Error(`Agent "${agentName}" not found in the default workspace`);

  // Drop the `origin` note: the service stores the contract fields only.
  const inputs = parsed.data.cases.map(({ origin: _origin, ...input }) => EvalCaseInput.parse(input));
  const service = new EvalService(new Container(loadConfig(process.env), db));
  const res = await service.loadCurated(ws.id, agent.id, inputs);
  return { added: res.added, skipped: res.skipped, datasetVersion: res.dataset_version };
}

/** `--agent "<name>"` or `--agent=<name>`; undefined when absent. */
function agentArg(argv: string[]): string | undefined {
  const i = argv.findIndex((a) => a === '--agent' || a.startsWith('--agent='));
  if (i < 0) return undefined;
  const arg = argv[i] ?? '';
  return (arg.includes('=') ? arg.slice(arg.indexOf('=') + 1) : argv[i + 1])?.trim() || undefined;
}

// CLI entrypoint
if (import.meta.url === `file://${process.argv[1]}`) {
  const agentName = agentArg(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!agentName) {
    console.error('Usage: pnpm eval:load-cases --agent "<name>"');
    process.exit(1);
  }
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const handle = createDb(url, { max: 1 });
  loadEvalCases(handle.db, agentName)
    .then(async (res) => {
      console.log(`${res.added} added, ${res.skipped.length} skipped`);
      console.log(`dataset version ${res.datasetVersion}`);
      await handle.close();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('✗ load failed:', err instanceof Error ? err.message : err);
      await handle.close().catch(() => {});
      process.exit(1);
    });
}
