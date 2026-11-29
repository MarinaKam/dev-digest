import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MockGitClient } from '../../server/src/adapters/mocks.js';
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
  | { kind: 'ok'; delayMs?: number }
  | { kind: 'reset' }
  | { kind: 'status'; status: number };

function completionBody(): string {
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
    usage: { prompt_tokens: 100, completion_tokens: 20, cost: 0.001 },
  });
}

/** A fake OpenRouter: each request takes the next behaviour from the queue. */
function fakeOpenRouter(queue: Behaviour[]) {
  const requests: number[] = [];
  const server: Server = createServer((req: IncomingMessage, res: ServerResponse) => {
    req.resume();
    req.on('end', () => {
      requests.push(Date.now());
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
      setTimeout(() => res.end(completionBody()), behaviour.delayMs ?? 0);
    });
  });
  return { server, requests };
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

function provider(attemptTimeoutMs = ATTEMPT_MS): OpenRouterProvider {
  return new OpenRouterProvider('test-key', {
    baseURL,
    attemptTimeoutMs,
    retryBackoffMs: 0,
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
    expect(attempts[0]).toMatch(/^model attempt 1\/3: stalled after \d+(\.\d)? s, retrying$/);
    expect(attempts[1]).toMatch(/^model attempt 2\/3: answered in \d+(\.\d)? s$/);
  });

  it('every attempt stalls: the run fails and the message lists each attempt', async () => {
    await start([{ kind: 'stall' }, { kind: 'stall' }, { kind: 'stall' }]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(), events)).rejects.toThrow(
      /^The model did not answer: 3 attempts: #1 stalled after [\d.]+ s, #2 stalled after [\d.]+ s, #3 stalled after [\d.]+ s$/,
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
      /^Time budget of 0\.9 s for one model call used up \(all files\): 2 attempts: #1 stalled after [\d.]+ s, #2 cut by the budget after [\d.]+ s$/,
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
