/**
 * A run that fails after paid model calls must record that usage in its row and
 * trace instead of zeros. The engine puts it on the thrown error as `usage`.
 */
import { describe, expect, it } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import type { Container } from '../src/platform/container.js';
import { RunBus } from '../src/platform/sse.js';
import { RunLogger } from '../src/platform/run-logger.js';
import { ReviewRunExecutor, RunCancelledError } from '../src/modules/reviews/run-executor.js';
import type { ReviewAgent, ReviewedPull, ReviewedRepo } from '../src/modules/reviews/types.js';

const pull = { id: 'pr-1', number: 7, title: 'T', author: 'u', body: null, base: 'main', headSha: 'abc', repoId: 'r1' } as unknown as ReviewedPull;
const repo = { owner: 'acme', name: 'api', clonePath: '/nonexistent' } as unknown as ReviewedRepo;
const agent = {
  id: 'a1',
  name: 'a',
  version: 1,
  provider: 'openai',
  model: 'm',
  systemPrompt: 's',
  repoIntel: false,
} as unknown as ReviewAgent;
const diff = {
  raw: 'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,2 @@\n x\n+y',
  files: [{ path: 'a.ts', additions: 1, deletions: 0, hunks: [] }],
} as unknown as UnifiedDiff;

type Completion = { status: string; tokensIn: number; tokensOut: number; costUsd?: number | null; error?: string };

async function failRun(thrown: Error) {
  const bus = new RunBus();
  const completions: Completion[] = [];
  const errors: string[] = [];
  const traces: { stats: { tokens_in: number; tokens_out: number; cost_usd: number | null } }[] = [];
  const repoStub = {
    completeAgentRun: async (_id: string, r: Completion) => void completions.push(r),
    saveRunTrace: async (_id: string, t: never) => void traces.push(t),
  };
  const llm = {
    id: 'openai',
    completeStructured: async () => {
      throw thrown;
    },
  };
  const container = {
    runBus: bus,
    llm: async () => llm,
    tokenizer: { count: () => 1 },
    config: { promptLogVerbose: false },
  } as unknown as Container;
  const agents = { promptSkills: async () => [], promptContextPaths: async () => ({ agent: [], skills: [] }) };
  const exec = new ReviewRunExecutor(container, repoStub as never, agents as never);
  const runLog = new RunLogger(bus, ['run-1']);
  await (
    exec as unknown as {
      runOneAgent(...a: unknown[]): Promise<unknown>;
    }
  )
    .runOneAgent('ws', pull, repo, diff, undefined, agent, 'run-1', runLog)
    .catch((e) => void errors.push((e as Error).message));
  return { completions, traces, errors };
}

describe('failed run usage', () => {
  it('records the usage of a schema-failed call in the run row and the trace', async () => {
    const err = Object.assign(new Error('bad schema'), {
      code: 'structured_output_invalid',
      tokensIn: 40,
      tokensOut: 5,
      costUsd: 0.002,
    });
    const { completions, traces } = await failRun(err);
    expect(completions[0]).toMatchObject({ status: 'failed', tokensIn: 40, tokensOut: 5, costUsd: 0.002 });
    expect(traces[0]?.stats).toMatchObject({ tokens_in: 40, tokens_out: 5, cost_usd: 0.002 });
  });

  it('keeps zeros and a null cost when no usage is known', async () => {
    const { completions, traces } = await failRun(new Error('network down'));
    expect(completions[0]).toMatchObject({ status: 'failed', tokensIn: 0, tokensOut: 0 });
    expect(completions[0]?.costUsd ?? null).toBeNull();
    expect(traces[0]?.stats).toMatchObject({ tokens_in: 0, tokens_out: 0, cost_usd: null });
  });

  it('records a null cost when the failed call has no cost', async () => {
    const err = Object.assign(new Error('bad schema'), {
      code: 'structured_output_invalid',
      tokensIn: 40,
      tokensOut: 5,
      costUsd: null,
    });
    const { completions } = await failRun(err);
    expect(completions[0]).toMatchObject({ tokensIn: 40, tokensOut: 5 });
    expect(completions[0]?.costUsd ?? null).toBeNull();
  });

  it('records the usage so far on a cancelled run', async () => {
    const err = Object.assign(new RunCancelledError(), { usage: { tokensIn: 7, tokensOut: 3, costUsd: 0.5 } });
    const { completions } = await failRun(err);
    expect(completions[0]).toMatchObject({ status: 'cancelled', tokensIn: 7, tokensOut: 3, costUsd: 0.5 });
  });
});
