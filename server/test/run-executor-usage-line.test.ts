/**
 * The run's usage log line carries the reasoning tokens, so a reasoning model's
 * hidden spend is visible next to `out=`. `unknown` = a provider that never
 * reports them.
 */
import { describe, expect, it } from 'vitest';
import type { UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import type { Container } from '../src/platform/container.js';
import { RunBus } from '../src/platform/sse.js';
import { RunLogger } from '../src/platform/run-logger.js';
import { ReviewRunExecutor } from '../src/modules/reviews/run-executor.js';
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

async function usageLine(llm: MockLLMProvider): Promise<{ line: string | undefined; requests: unknown[] }> {
  const bus = new RunBus();
  const repoStub = { completeAgentRun: async () => undefined, saveRunTrace: async () => undefined };
  const container = {
    runBus: bus,
    llm: async () => llm,
    tokenizer: { count: () => 1 },
    config: { promptLogVerbose: false },
    // Persistence is out of scope here: the usage line is logged before it.
    unitOfWork: async () => {
      throw new Error('stop after the usage line');
    },
  } as unknown as Container;
  const agents = { promptSkills: async () => [], promptContextPaths: async () => ({ agent: [], skills: [] }) };
  const exec = new ReviewRunExecutor(container, repoStub as never, agents as never);
  const runLog = new RunLogger(bus, ['run-1']);
  await (exec as unknown as { runOneAgent(...a: unknown[]): Promise<unknown> })
    .runOneAgent('ws', pull, repo, diff, undefined, agent, 'run-1', runLog)
    .catch(() => undefined);
  return {
    line: bus.buffer('run-1').map((e) => e.msg).find((m) => m.startsWith('usage:')),
    requests: llm.calls.map((c) => c.req),
  };
}

const review = { verdict: 'approve', summary: 's', score: 100, findings: [] };

describe('run usage line', () => {
  it('prints the reasoning tokens', async () => {
    const { line, requests } = await usageLine(new MockLLMProvider('openai', { structured: review, reasoningTokens: 20 }));
    expect(line).toBe('usage: in=100 out=50 cost=$0.001 reasoning=20');
    // Reviews stay on the model default: no reasoning control is sent.
    expect(requests.length).toBeGreaterThan(0);
    for (const req of requests) expect(req).not.toHaveProperty('reasoning');
  });

  it('prints unknown when the provider reports none', async () => {
    const { line } = await usageLine(new MockLLMProvider('openai', { structured: review }));
    expect(line).toBe('usage: in=100 out=50 cost=$0.001 reasoning=unknown');
  });
});
