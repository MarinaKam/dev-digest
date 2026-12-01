/**
 * A secret in an error message must not reach the Live Log, `agent_runs.error`
 * or the stored trace through `ReviewRunExecutor`. The messages come from
 * outside the process (provider SDK, repo-intel, git), so they can echo a key
 * or a URL with credentials.
 */
import { describe, expect, it } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { RunBus } from '../src/platform/sse.js';
import { RunLogger } from '../src/platform/run-logger.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
import type { ReviewAgent, ReviewedPull, ReviewedRepo } from '../src/modules/reviews/types.js';

const OPENROUTER = 'sk-or-v1-abc123def456abc123def456abc123def456';
const GITHUB = 'ghp_0123456789abcdefghijklmnopqrstuvwxyz';
const LEAKY = `boom: key ${OPENROUTER} and https://x-access-token:${GITHUB}@github.com/o/r.git`;

function expectClean(text: string): void {
  expect(text).not.toContain(OPENROUTER);
  expect(text).not.toContain('sk-or-v1');
  expect(text).not.toContain(GITHUB);
  expect(text).not.toContain('ghp_');
  expect(text).toContain('[REDACTED]');
}

const pull = { id: 'pr-1', number: 7, base: 'main', headSha: 'abc' } as unknown as ReviewedPull;
const repo = { owner: 'acme', name: 'api' } as unknown as ReviewedRepo;
const agent = { name: 'a', version: 1, provider: 'openai', model: 'm', systemPrompt: '' } as unknown as ReviewAgent;

describe('ReviewRunExecutor error redaction', () => {
  it('diff load failure: Live Log, stored error, trace and stdout carry no secret', async () => {
    // Catches: err.message from the diff source stored verbatim.
    const bus = new RunBus();
    const stored: { error?: string }[] = [];
    const traces: unknown[] = [];
    const stdout: string[] = [];
    const repoStub = {
      completeAgentRun: async (_id: string, r: { error?: string }) => void stored.push(r),
      saveRunTrace: async (_id: string, t: unknown) => void traces.push(t),
    };
    const container = {
      runBus: bus,
      git: { diff: async () => { throw new Error(LEAKY); } },
      reviewRepo: { getPrFiles: async () => { throw new Error(LEAKY); } },
    } as unknown as Container;
    const sink = (obj: unknown, msg?: string) => void stdout.push(`${msg ?? ''} ${JSON.stringify(obj)}`);
    const logger = { info: sink, warn: sink, error: sink, debug: sink };
    const exec = new ReviewRunExecutor(container, repoStub as never, {} as never);

    await exec.executeRuns('ws', pull, repo, [{ agent, runId: 'run-1' }], logger);

    expect(stored).toHaveLength(1);
    expectClean(stored[0]?.error ?? '');
    expectClean(bus.buffer('run-1').map((e) => e.msg).join('\n'));
    expectClean(JSON.stringify(traces));
    expectClean(stdout.join('\n'));
  });

  it('repo-intel failure in the callers digest: the Live Log line carries no secret', async () => {
    // Catches: a repo-intel error echoing a key into an enrichment log line.
    const bus = new RunBus();
    const container = {
      runBus: bus,
      repoIntel: { getCallerSignatures: async () => { throw new Error(LEAKY); } },
    } as unknown as Container;
    const exec = new ReviewRunExecutor(container, {} as never, {} as never);
    const diff = { raw: '', files: [{ path: 'x.ts', additions: 1, deletions: 0, hunks: [] }] } as UnifiedDiff;
    const runLog = new RunLogger(bus, ['run-1']);

    const out = await (
      exec as unknown as {
        buildCallersDigest(r: string, d: UnifiedDiff, l: RunLogger): Promise<string | undefined>;
      }
    ).buildCallersDigest('repo-1', diff, runLog);

    expect(out).toBeUndefined();
    expectClean(bus.buffer('run-1').map((e) => e.msg).join('\n'));
  });
});
