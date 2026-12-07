import { describe, it, expect } from 'vitest';
import type { LLMProvider, StructuredResult } from '@devdigest/shared';
import { MockLLMProvider, MockGitClient } from '../../server/src/adapters/mocks.js';
import { reviewPullRequest } from '../src/index.js';

/**
 * Engine-level test for reviewPullRequest (the core lifted out of the server's
 * runOneAgent). Uses the server's mock LLM + git so we exercise the real
 * assemble → completeStructured → reduce → grounding pipeline with no DB/SSE.
 */
describe('reviewPullRequest (engine)', () => {
  // One grounded finding (line 11 is in the MockGitClient diff) + one
  // hallucinated finding (line 999) the grounding gate must drop.
  const fixture = {
    verdict: 'request_changes',
    summary: 'secret key committed',
    score: 38,
    findings: [
      {
        id: 'f1',
        severity: 'CRITICAL',
        category: 'security',
        title: 'Hardcoded Stripe secret key',
        file: 'src/config.ts',
        start_line: 11,
        end_line: 11,
        rationale: 'sk_live in diff',
        confidence: 0.98,
        kind: 'finding',
      },
      {
        id: 'f-hallucinated',
        severity: 'WARNING',
        category: 'bug',
        title: 'phantom finding on a line not in the diff',
        file: 'src/config.ts',
        start_line: 999,
        end_line: 999,
        rationale: 'not real',
        confidence: 0.3,
        kind: 'finding',
      },
    ],
  };

  it('single-pass: assembles, grounds, drops the hallucinated finding', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();

    const events: string[] = [];
    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'gpt-4.1',
      diff,
      llm,
      task: 'Review PR #482',
      onEvent: (e) => events.push(e.msg),
    });

    expect(outcome.mode).toBe('single-pass');
    expect(outcome.grounding).toBe('1/2 passed');
    expect(outcome.review.findings).toHaveLength(1);
    expect(outcome.review.findings[0]!.start_line).toBe(11);
    expect(outcome.dropped).toHaveLength(1);
    // Score is derived from the SURVIVING findings, not the model's self-reported
    // 38: one CRITICAL remains after grounding ⇒ 100 − 35 = 65.
    expect(outcome.review.score).toBe(65);
    // progress is surfaced (server bridges this onto SSE; runner logs it)
    expect(events.some((m) => m.includes('Citation grounding'))).toBe(true);
  });

  it('score is deterministic from findings: a clean approve scores 100', async () => {
    // Model "approves" but reports a nonsense low score (the cheap-model bug).
    // The engine must ignore that and score the zero findings as a perfect 100.
    const clean = { verdict: 'approve', summary: 'looks good', score: 10, findings: [] };
    const llm = new MockLLMProvider('openai', { structured: clean });
    const diff = await new MockGitClient().diff();

    const outcome = await reviewPullRequest({
      systemPrompt: 'security reviewer',
      model: 'deepseek/deepseek-v4-flash',
      diff,
      llm,
      task: 'Review PR #5',
    });

    expect(outcome.review.findings).toHaveLength(0);
    expect(outcome.review.score).toBe(100);
  });

  it('checkCancelled throwing aborts before the LLM call', async () => {
    const llm = new MockLLMProvider('openai', { structured: fixture });
    const diff = await new MockGitClient().diff();
    await expect(
      reviewPullRequest({
        systemPrompt: 's',
        model: 'gpt-4.1',
        diff,
        llm,
        checkCancelled: () => {
          throw new Error('cancelled');
        },
      }),
    ).rejects.toThrow('cancelled');
  });

  it('forwards sessionId to every LLM call (OpenRouter session grouping)', async () => {
    const seen: (string | undefined)[] = [];
    const recorder: LLMProvider = {
      id: 'openrouter',
      async completeStructured<T>(req): Promise<StructuredResult<T>> {
        seen.push(req.sessionId);
        return {
          data: fixture as unknown as T,
          model: req.model,
          tokensIn: 0,
          tokensOut: 0,
          costUsd: 0,
          raw: '',
          attempts: 1,
        };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
    const diff = await new MockGitClient().diff();
    await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm: recorder, sessionId: 'sess-abc' });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((s) => s === 'sess-abc')).toBe(true);
  });

  describe('usage of a failed run', () => {
    const twoFileDiff = new MockGitClient({
      diff:
        'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,2 @@\n x\n+y\n' +
        'diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1,1 +1,2 @@\n x\n+y',
    } as never);

    function llmFailingSecondCall(second: () => Error): LLMProvider {
      let n = 0;
      return {
        id: 'openrouter',
        async completeStructured<T>(req): Promise<StructuredResult<T>> {
          n += 1;
          if (n === 2) throw second();
          return {
            data: { verdict: 'approve', summary: 's', score: 100, findings: [] } as unknown as T,
            model: req.model,
            tokensIn: 100,
            tokensOut: 10,
            costUsd: 0.01,
            raw: '',
            attempts: 1,
          };
        },
        async listModels() {
          return [];
        },
        async complete() {
          throw new Error('not used');
        },
        async embed() {
          return [];
        },
      };
    }

    const schemaFailure = () =>
      Object.assign(new Error('bad schema'), {
        code: 'structured_output_invalid',
        tokensIn: 40,
        tokensOut: 5,
        costUsd: 0.002,
      });

    async function run(llm: LLMProvider, extra: object = {}): Promise<unknown> {
      const diff = await twoFileDiff.diff();
      try {
        await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm, strategy: 'map-reduce', ...extra });
      } catch (err) {
        return err;
      }
      throw new Error('expected a throw');
    }

    it('adds the usage of answered chunks and of the schema-failed call to the thrown error', async () => {
      const err = (await run(llmFailingSecondCall(schemaFailure))) as Error & { usage?: unknown };
      expect(err.message).toBe('bad schema');
      expect((err as { code?: string }).code).toBe('structured_output_invalid');
      expect(err.usage).toEqual({ tokensIn: 140, tokensOut: 15, costUsd: 0.012 });
    });

    it('counts only the answered chunks when the failure carries no usage', async () => {
      const err = (await run(llmFailingSecondCall(() => new Error('network')))) as Error & { usage?: unknown };
      expect(err.usage).toEqual({ tokensIn: 100, tokensOut: 10, costUsd: 0.01 });
    });

    it('costUsd is null when the failed call has a null cost', async () => {
      const err = (await run(
        llmFailingSecondCall(() => Object.assign(schemaFailure(), { costUsd: null })),
      )) as Error & { usage?: { costUsd: number | null } };
      expect(err.usage?.costUsd).toBeNull();
      expect(err.usage).toMatchObject({ tokensIn: 140, tokensOut: 15 });
    });

    it('leaves a cancellation as the same error object, annotated with the usage so far', async () => {
      const cancelled = new Error('cancelled');
      let n = 0;
      const err = await run(llmFailingSecondCall(() => new Error('unused')), {
        checkCancelled: () => {
          n += 1;
          if (n === 2) throw cancelled;
        },
      });
      expect(err).toBe(cancelled);
      expect((err as { usage?: unknown }).usage).toEqual({ tokensIn: 100, tokensOut: 10, costUsd: 0.01 });
    });

    it('adds no usage when the very first call fails without usage', async () => {
      const llm = llmFailingSecondCall(() => new Error('x'));
      const diff = await new MockGitClient().diff();
      const failing: LLMProvider = {
        ...llm,
        completeStructured: async () => {
          throw new Error('network');
        },
      };
      let caught: unknown;
      try {
        await reviewPullRequest({ systemPrompt: 's', model: 'm', diff, llm: failing });
      } catch (e) {
        caught = e;
      }
      expect((caught as { usage?: unknown }).usage).toBeUndefined();
    });
  });
});

describe('reviewPullRequest reasoning tokens', () => {
  const twoFileDiff = new MockGitClient({
    diff:
      'diff --git a/a.ts b/a.ts\n--- a/a.ts\n+++ b/a.ts\n@@ -1,1 +1,2 @@\n x\n+y\n' +
      'diff --git a/b.ts b/b.ts\n--- a/b.ts\n+++ b/b.ts\n@@ -1,1 +1,2 @@\n x\n+y',
  } as never);

  /** One answer per call, in order; records the requests it received. */
  function llmAnswering(reasoning: (number | null | undefined)[]) {
    const requests: object[] = [];
    let n = 0;
    const llm: LLMProvider = {
      id: 'openrouter',
      async completeStructured<T>(req): Promise<StructuredResult<T>> {
        requests.push(req);
        const reasoningTokens = reasoning[n++];
        return {
          data: { verdict: 'approve', summary: 's', score: 100, findings: [] } as unknown as T,
          model: req.model,
          tokensIn: 100,
          tokensOut: 10,
          costUsd: 0.01,
          ...(reasoningTokens === undefined ? {} : { reasoningTokens }),
          raw: '',
          attempts: 1,
        };
      },
      async listModels() {
        return [];
      },
      async complete() {
        throw new Error('not used');
      },
      async embed() {
        return [];
      },
    };
    return { llm, requests };
  }

  const review = async (llm: LLMProvider) =>
    reviewPullRequest({
      systemPrompt: 's',
      model: 'm',
      diff: await twoFileDiff.diff(),
      llm,
      strategy: 'map-reduce',
    });

  it('sums the reasoning tokens of every chunk', async () => {
    const { llm, requests } = llmAnswering([10, 10, 10, 10]);
    const outcome = await review(llm);
    expect(requests.length).toBeGreaterThan(1);
    expect(outcome.reasoningTokens).toBe(10 * requests.length);
  });

  it('is null when any chunk did not report reasoning tokens', async () => {
    const { llm } = llmAnswering([30, null, 7, 7]);
    expect((await review(llm)).reasoningTokens).toBeNull();
    const absent = llmAnswering([30, undefined, 7, 7]);
    expect((await review(absent.llm)).reasoningTokens).toBeNull();
  });

  it('never asks for a reasoning effort: reviews stay on the model default', async () => {
    const { llm, requests } = llmAnswering([1, 1, 1, 1]);
    await review(llm);
    expect(requests.length).toBeGreaterThan(0);
    for (const req of requests) expect(req).not.toHaveProperty('reasoning');
  });
});
