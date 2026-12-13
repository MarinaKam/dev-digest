import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { MockGitClient } from '../../server/src/adapters/mocks.js';
import { StructuredOutputError, type LlmAttempt } from '@devdigest/shared';
import { withAttempts } from '../src/llm/attempts.js';
import { OpenRouterProvider, reviewPullRequest, type ReviewEvent } from '../src/index.js';

/**
 * Transport behaviour of the OpenRouter provider against a local HTTP server
 * on 127.0.0.1 (no outside network). The provider runs through the real
 * OpenAI SDK and its node-fetch, so "headers arrive, the body never does" is
 * exercised on the same code path as the hang seen against OpenRouter.
 */

/** One grounded finding: line 11 of src/config.ts is in MockGitClient's diff. */
const REVIEW = {
  verdict: 'request_changes',
  summary: 'secret key committed',
  score: 40,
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
  ],
};

type Behaviour =
  | { kind: 'stall' }
  | { kind: 'ok'; delayMs?: number; reasoningTokens?: number }
  | { kind: 'empty'; reasoningTokens?: number }
  | { kind: 'reset' }
  | { kind: 'status'; status: number };

function completionBody(reasoningTokens?: number): string {
  return JSON.stringify({
    id: 'gen-1',
    object: 'chat.completion',
    created: 0,
    model: 'deepseek/deepseek-v4-flash',
    choices: [
      {
        index: 0,
        message: { role: 'assistant', content: JSON.stringify(REVIEW) },
        finish_reason: 'stop',
      },
    ],
    usage: {
      prompt_tokens: 100,
      completion_tokens: 20,
      cost: 0.001,
      ...(reasoningTokens === undefined ? {} : { completion_tokens_details: { reasoning_tokens: reasoningTokens } }),
    },
  });
}

/** A fake OpenRouter: each request takes the next behaviour from the queue. */
function fakeOpenRouter(queue: Behaviour[]) {
  const requests: number[] = [];
  const bodies: Record<string, unknown>[] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      requests.push(Date.now());
      try {
        bodies.push(JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>);
      } catch {
        bodies.push({});
      }
      const behaviour = queue.shift() ?? { kind: 'stall' };
      if (behaviour.kind === 'status') {
        res.writeHead(behaviour.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'nope' } }));
        return;
      }
      // Headers first, as OpenRouter does, before the generation is done.
      res.writeHead(200, { 'content-type': 'application/json' });
      res.flushHeaders();
      if (behaviour.kind === 'stall') return; // body never comes
      if (behaviour.kind === 'reset') {
        res.write('{"id":"gen-1","choi');
        setTimeout(() => req.socket.destroy(), 20);
        return;
      }
      if (behaviour.kind === 'empty') {
        // A reasoning model that spent max_tokens on reasoning: no content, usage with cost.
        res.end(
          JSON.stringify({
            id: 'gen-2',
            object: 'chat.completion',
            created: 0,
            model: 'deepseek/deepseek-v4-flash',
            choices: [{ index: 0, message: { role: 'assistant', content: '' }, finish_reason: 'length' }],
            usage: {
              prompt_tokens: 50,
              completion_tokens: 30,
              cost: 0.002,
              ...(behaviour.reasoningTokens === undefined
                ? {}
                : { completion_tokens_details: { reasoning_tokens: behaviour.reasoningTokens } }),
            },
          }),
        );
        return;
      }
      setTimeout(() => res.end(completionBody(behaviour.reasoningTokens)), behaviour.delayMs ?? 0);
    });
  });
  return { server, requests, bodies };
}

let fake: ReturnType<typeof fakeOpenRouter>;
let baseURL: string;
/** The server this test started, if any; closed after each test. */
let running: Server | null = null;

async function start(queue: Behaviour[]): Promise<void> {
  fake = fakeOpenRouter(queue);
  running = fake.server;
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  const { port } = fake.server.address() as AddressInfo;
  baseURL = `http://127.0.0.1:${port}/api/v1`;
}

beforeEach(() => {
  baseURL = '';
});

afterEach(async () => {
  const server = running;
  running = null;
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

/** Time limit of one attempt in these tests: short, with room for a loaded machine. */
const ATTEMPT_MS = 400;

function provider(
  attemptTimeoutMs = ATTEMPT_MS,
  extra: { retryBackoffMs?: number; maxRetries?: number } = {},
): OpenRouterProvider {
  return new OpenRouterProvider('test-key', {
    baseURL,
    attemptTimeoutMs,
    // A review streams, so its stalls here are cut by the first-text limit.
    firstTextTimeoutMs: attemptTimeoutMs,
    retryBackoffMs: 0,
    ...extra,
  });
}

/** A diff of three files, so `map-reduce` makes three model calls. */
const THREE_FILE_DIFF = ['src/config.ts', 'src/a.ts', 'src/b.ts']
  .map(
    (path) =>
      `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,`,
  )
  .join('\n');

interface ReviewOptions {
  budgetMs?: number;
  strategy?: 'map-reduce';
  diff?: string;
}

async function review(llm: OpenRouterProvider, events: ReviewEvent[], opts: ReviewOptions = {}) {
  return reviewPullRequest({
    systemPrompt: 'general reviewer',
    model: 'deepseek/deepseek-v4-flash',
    diff: await new MockGitClient(opts.diff ? { diff: opts.diff } : {}).diff(),
    llm,
    task: 'Review PR #4',
    onEvent: (e) => events.push(e),
    ...(opts.budgetMs ? { budgetMs: opts.budgetMs } : {}),
    ...(opts.strategy ? { strategy: opts.strategy } : {}),
  });
}

function attemptLines(events: ReviewEvent[]): string[] {
  return events.map((e) => e.msg).filter((m) => m.startsWith('model attempt'));
}

// A review asks for a stream; this server answers with one JSON body, so these tests also
// cover a provider that ignores `stream: true`. Streamed answers are in `stream.test.ts`.
describe('OpenRouterProvider transport: stalled and broken responses', () => {
  it('headers arrive and the body never does: the next attempt is made and the run completes', async () => {
    await start([{ kind: 'stall' }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events);

    expect(outcome.review.findings).toHaveLength(1);
    expect(outcome.review.findings[0]?.title).toBe('Hardcoded Stripe secret key');
    expect(fake.requests).toHaveLength(2);
    const attempts = events.map((e) => e.msg).filter((m) => m.startsWith('model attempt'));
    expect(attempts).toHaveLength(2);
    expect(attempts[0]).toMatch(/^model attempt 1\/3: no first text after \d+(\.\d)? s, retrying$/);
    expect(attempts[1]).toMatch(/^model attempt 2\/3: answered in \d+(\.\d)? s$/);
  });

  it('every attempt stalls: the run fails and the message lists each attempt', async () => {
    await start([{ kind: 'stall' }, { kind: 'stall' }, { kind: 'stall' }]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(), events)).rejects.toThrow(
      /^The model did not answer: 3 attempts: #1 no first text after [\d.]+ s, #2 no first text after [\d.]+ s, #3 no first text after [\d.]+ s$/,
    );
    expect(fake.requests).toHaveLength(3);
  });

  it('each attempt gets a fresh time limit: a second answer that ends after the first limit is kept', async () => {
    // Attempt 1 is cut at 400 ms; attempt 2 answers 150 ms after its own start,
    // i.e. about 550 ms after attempt 1 began. A limit shared across attempts
    // would have cut it; its own limit leaves 250 ms of slack for a slow machine.
    await start([{ kind: 'stall' }, { kind: 'ok', delayMs: 150 }]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events);

    expect(outcome.review.findings).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    const [first = 0, second = 0] = fake.requests;
    expect(second - first).toBeGreaterThanOrEqual(ATTEMPT_MS - 10);
  });

  it('the connection is reset while the body is read: the request is made again', async () => {
    await start([{ kind: 'reset' }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events);

    expect(outcome.review.findings).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    const first = events.map((e) => e.msg).find((m) => m.startsWith('model attempt 1/3'));
    expect(first).toMatch(/^model attempt 1\/3: .+ after [\d.]+ s, retrying$/);
    expect(first).not.toMatch(/stalled/);
  });

  it('the budget of a model call ends the run without another attempt and without a JSON reprompt', async () => {
    await start([{ kind: 'stall' }, { kind: 'stall' }, { kind: 'stall' }]);
    const events: ReviewEvent[] = [];

    // 900 ms budget, 600 ms per attempt: attempt 1 stalls at 600 ms, attempt 2
    // is cut by the budget at 900 ms (300 ms before its own limit), attempt 3
    // is never made. Each boundary has 300 ms of slack.
    await expect(review(provider(600), events, { budgetMs: 900 })).rejects.toThrow(
      /^Time budget of 0\.9 s for one model call used up \(all files\): 2 attempts: #1 no first text after [\d.]+ s, #2 cut by the budget after [\d.]+ s$/,
    );
    expect(fake.requests).toHaveLength(2);
  });

  it('map-reduce: calls that together take longer than one call\'s budget still complete', async () => {
    // Three files, each answered after 250 ms: about 750 ms in all, against a
    // 500 ms budget per call. A single budget for the whole review cuts call 3.
    await start([
      { kind: 'ok', delayMs: 250 },
      { kind: 'ok', delayMs: 250 },
      { kind: 'ok', delayMs: 250 },
    ]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events, {
      budgetMs: 500,
      strategy: 'map-reduce',
      diff: THREE_FILE_DIFF,
    });

    expect(outcome.mode).toBe('map-reduce');
    expect(outcome.chunks).toHaveLength(3);
    expect(fake.requests).toHaveLength(3);
    const [first = 0, , third = 0] = fake.requests;
    expect(third - first).toBeGreaterThanOrEqual(490);
  });

  it('HTTP 503 and then an answer: the request is made again and the attempt is logged', async () => {
    await start([{ kind: 'status', status: 503 }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events);

    expect(outcome.review.findings).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    const attempts = attemptLines(events);
    expect(attempts[0]).toMatch(/^model attempt 1\/3: HTTP 503 after [\d.]+ s, retrying$/);
    expect(attempts[1]).toMatch(/^model attempt 2\/3: answered in [\d.]+ s$/);
  });

  it('HTTP 429 on every attempt: three requests, then the run fails with each attempt', async () => {
    const tooMany = { kind: 'status', status: 429 } as const;
    await start([tooMany, tooMany, tooMany]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(), events)).rejects.toThrow(
      /^The model did not answer: 3 attempts: #1 HTTP 429 after [\d.]+ s, #2 HTTP 429 after [\d.]+ s, #3 HTTP 429 after [\d.]+ s$/,
    );
    expect(fake.requests).toHaveLength(3);
  });

  it('a client error (401) is not retried', async () => {
    await start([{ kind: 'status', status: 401 }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(), events)).rejects.toThrow(/401/);
    expect(fake.requests).toHaveLength(1);
  });
});

describe('OpenRouterProvider transport: budget, final errors and no retries', () => {
  it('the budget runs out during the retry backoff: no further attempt, and the error names the budget', async () => {
    await start([{ kind: 'stall' }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    // Attempt 1 stalls at 300 ms; the backoff before attempt 2 would last 2 s;
    // the 700 ms budget fires inside it. The run must end then, not after it.
    const started = Date.now();
    await expect(review(provider(300, { retryBackoffMs: 2_000 }), events, { budgetMs: 700 })).rejects.toThrow(
      /^Time budget of 0\.7 s for one model call used up \(all files\): 1 attempt: #1 no first text after [\d.]+ s$/,
    );
    expect(Date.now() - started).toBeLessThan(1_500);
    expect(fake.requests).toHaveLength(1);
  });

  it('maxRetries: 0 makes exactly one attempt on a stall', async () => {
    await start([{ kind: 'stall' }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(ATTEMPT_MS, { maxRetries: 0 }), events)).rejects.toThrow(
      /^The model did not answer: 1 attempt: #1 no first text after [\d.]+ s$/,
    );
    expect(fake.requests).toHaveLength(1);
    expect(attemptLines(events)).toEqual([expect.stringMatching(/^model attempt 1\/1: no first text after [\d.]+ s$/)]);
  });
});

describe('withAttempts error mapping', () => {
  const OPTS = { attemptTimeoutMs: 5_000, maxAttempts: 3, backoffMs: 0 };

  it('a plain Error from the request is not retried and keeps its message', async () => {
    let calls = 0;
    const attempts: LlmAttempt[] = [];
    const boom = new Error('schema mismatch in the answer');

    const run = withAttempts(
      async () => {
        calls++;
        throw boom;
      },
      { ...OPTS, onAttempt: (a) => attempts.push(a) },
    );

    await expect(run).rejects.toBe(boom);
    expect(calls).toBe(1);
    expect(attempts).toEqual([
      expect.objectContaining({ attempt: 1, outcome: 'error', willRetry: false }),
    ]);
    expect(attempts[0]?.detail).toMatch(/^schema mismatch in the answer after [\d.]+ s$/);
  });

  it('the budget fires between the budget check and the limit check: the attempt is a budget cut, not a stall', async () => {
    // A budget whose `aborted` turns true right after classify() first reads it,
    // i.e. it fires while the stall is being classified. The request fails like a
    // stalled one: it rejects once its own time limit has aborted the signal.
    const budget = new AbortController().signal;
    let failed = false;
    let readsAfterFailure = 0;
    Object.defineProperty(budget, 'aborted', {
      get: () => failed && readsAfterFailure++ > 0,
    });
    let calls = 0;
    const attempts: LlmAttempt[] = [];

    const run = withAttempts(
      (signal) => {
        calls++;
        return new Promise<never>((_, reject) => {
          signal.addEventListener('abort', () => {
            failed = true;
            reject(signal.reason);
          });
        });
      },
      { ...OPTS, attemptTimeoutMs: 50, budget, onAttempt: (a) => attempts.push(a) },
    );

    await expect(run).rejects.toThrow(/^The time budget was used up: 1 attempt: #1 cut by the budget after [\d.]+ s$/);
    expect(calls).toBe(1);
    expect(attempts).toEqual([expect.objectContaining({ outcome: 'budget', willRetry: false })]);
  });
});

describe('OpenRouterProvider options', () => {
  it.each([
    ['maxRetries', { maxRetries: -1 }],
    ['maxRetries', { maxRetries: 1.5 }],
    ['maxRetries', { maxRetries: Number.NaN }],
    ['maxRetries', { maxRetries: Number.POSITIVE_INFINITY }],
    ['attemptTimeoutMs', { attemptTimeoutMs: 0 }],
    ['attemptTimeoutMs', { attemptTimeoutMs: -5 }],
    ['attemptTimeoutMs', { attemptTimeoutMs: Number.NaN }],
    ['attemptTimeoutMs', { attemptTimeoutMs: Number.POSITIVE_INFINITY }],
    ['retryBackoffMs', { retryBackoffMs: -1 }],
    ['retryBackoffMs', { retryBackoffMs: Number.NaN }],
  ])('rejects an invalid %s (%o)', (name, opts) => {
    expect(() => new OpenRouterProvider('test-key', opts)).toThrow(RangeError);
    expect(() => new OpenRouterProvider('test-key', opts)).toThrow(new RegExp(`^OpenRouterProvider: ${name} `));
  });

  it('accepts the edge values: no retries, a 1 ms limit, no backoff', () => {
    expect(
      () => new OpenRouterProvider('test-key', { maxRetries: 0, attemptTimeoutMs: 1, retryBackoffMs: 0 }),
    ).not.toThrow();
  });
});

describe('OpenRouterProvider transportRetries', () => {
  const request = (extra: { transportRetries?: number; onAttempt?: (a: LlmAttempt) => void }) => ({
    model: 'deepseek/deepseek-v4-flash',
    messages: [{ role: 'user' as const, content: 'hi' }],
    schema: z.object({ verdict: z.string() }).passthrough(),
    schemaName: 'review',
    ...extra,
  });

  it('transportRetries 0 → one attempt, onAttempt willRetry false', async () => {
    await start([{ kind: 'status', status: 503 }, { kind: 'ok' }]);
    const attempts: LlmAttempt[] = [];

    await expect(
      provider().completeStructured(request({ transportRetries: 0, onAttempt: (a) => attempts.push(a) })),
    ).rejects.toThrow();

    expect(fake.requests).toHaveLength(1);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]).toMatchObject({ maxAttempts: 1, willRetry: false });
  });

  it('unset → the constructor default still retries', async () => {
    await start([{ kind: 'status', status: 503 }, { kind: 'ok' }]);

    await provider().completeStructured(request({}));

    expect(fake.requests).toHaveLength(2);
  });

  it('rejects an invalid transportRetries', async () => {
    await start([]);
    await expect(provider().completeStructured(request({ transportRetries: -1 }))).rejects.toThrow(RangeError);
  });
});

describe('OpenRouterProvider structured output that never validates', () => {
  it('throws StructuredOutputError carrying the summed usage of every paid attempt', async () => {
    await start([{ kind: 'empty' }, { kind: 'empty' }, { kind: 'empty' }]);
    const err = await provider()
      .completeStructured({
        model: 'deepseek/deepseek-v4-flash',
        schema: z.object({ ok: z.boolean() }),
        schemaName: 'probe',
        messages: [{ role: 'user', content: 'hi' }],
        maxRetries: 2,
      })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('failed schema validation');
    expect(e.tokensIn).toBe(150);
    expect(e.tokensOut).toBe(90);
    expect(e.costUsd).toBeCloseTo(0.006, 6);
    expect(e.attempts).toBe(3);
    expect(e.code).toBe('structured_output_invalid');
  });
});

describe('OpenRouterProvider reasoning control and measurement', () => {
  const probe = (extra: { reasoning?: { effort: 'none' | 'high' } } = {}) => ({
    model: 'deepseek/deepseek-v4-flash',
    schema: z.object({ verdict: z.string() }).passthrough(),
    schemaName: 'probe',
    messages: [{ role: 'user' as const, content: 'hi' }],
    ...extra,
  });

  it('sends the reasoning effort in the body when the request sets it', async () => {
    await start([{ kind: 'ok' }]);
    await provider().completeStructured(probe({ reasoning: { effort: 'none' } }));
    expect(fake.bodies[0]?.reasoning).toEqual({ effort: 'none' });
  });

  it('names the default effort of deepseek-v4-flash: some hosts skip reasoning when it is left out', async () => {
    await start([{ kind: 'ok' }]);
    await provider().completeStructured(probe());
    expect(fake.bodies[0]?.reasoning).toEqual({ effort: 'high' });
  });

  it('sends no reasoning field for another model when the request does not set it', async () => {
    await start([{ kind: 'ok' }]);
    await provider().completeStructured({ ...probe(), model: 'openai/gpt-4.1' });
    expect(fake.bodies[0]).not.toHaveProperty('reasoning');
  });

  it('a review on deepseek-v4-flash asks for reasoning', async () => {
    await start([{ kind: 'ok' }]);
    await review(provider(), []);
    expect(fake.bodies[0]?.reasoning).toEqual({ effort: 'high' });
  });

  it('does not send reasoning to a plain OpenAI-compatible endpoint', async () => {
    await start([{ kind: 'ok' }]);
    const p = new OpenRouterProvider('test-key', { baseURL, id: 'openai', attemptTimeoutMs: ATTEMPT_MS, retryBackoffMs: 0 });
    await p.completeStructured(probe({ reasoning: { effort: 'none' } }));
    expect(fake.bodies[0]).not.toHaveProperty('reasoning');
  });

  it('reads usage.completion_tokens_details.reasoning_tokens', async () => {
    await start([{ kind: 'ok', reasoningTokens: 7 }]);
    const res = await provider().completeStructured(probe());
    expect(res.reasoningTokens).toBe(7);
  });

  it('reports null when the provider never reports reasoning tokens', async () => {
    await start([{ kind: 'ok' }]);
    const res = await provider().completeStructured(probe());
    expect(res.reasoningTokens).toBeNull();
  });

  it('sums reasoning tokens across the reprompt attempts', async () => {
    await start([{ kind: 'empty', reasoningTokens: 25 }, { kind: 'ok', reasoningTokens: 5 }]);
    const res = await provider().completeStructured(probe());
    expect(res.attempts).toBe(2);
    expect(res.reasoningTokens).toBe(30);
  });
});
