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

async function start(queue: Behaviour[]): Promise<void> {
  fake = fakeOpenRouter(queue);
  await new Promise<void>((resolve) => fake.server.listen(0, '127.0.0.1', resolve));
  const { port } = fake.server.address() as AddressInfo;
  baseURL = `http://127.0.0.1:${port}/api/v1`;
}

beforeEach(() => {
  baseURL = '';
});

afterEach(async () => {
  fake.server.closeAllConnections();
  await new Promise<void>((resolve) => fake.server.close(() => resolve()));
});

function provider(): OpenRouterProvider {
  return new OpenRouterProvider('test-key', {
    baseURL,
    attemptTimeoutMs: 300,
    retryBackoffMs: 0,
  });
}

async function review(llm: OpenRouterProvider, events: ReviewEvent[], budgetMs?: number) {
  return reviewPullRequest({
    systemPrompt: 'general reviewer',
    model: 'deepseek/deepseek-v4-flash',
    diff: await new MockGitClient().diff(),
    llm,
    task: 'Review PR #4',
    onEvent: (e) => events.push(e),
    ...(budgetMs ? { budgetMs } : {}),
  });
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
    // Attempt 1 is cut at 300 ms; attempt 2 answers 200 ms after its own start,
    // i.e. about 500 ms after attempt 1 began. A limit shared across attempts
    // would have cut it too.
    await start([{ kind: 'stall' }, { kind: 'ok', delayMs: 200 }]);
    const events: ReviewEvent[] = [];

    const outcome = await review(provider(), events);

    expect(outcome.review.findings).toHaveLength(1);
    expect(fake.requests).toHaveLength(2);
    const [first = 0, second = 0] = fake.requests;
    expect(second - first).toBeGreaterThanOrEqual(290);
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

  it('the overall budget ends the run without another attempt and without a JSON reprompt', async () => {
    await start([{ kind: 'stall' }, { kind: 'stall' }, { kind: 'stall' }]);
    const events: ReviewEvent[] = [];

    // 450 ms budget, 300 ms per attempt: attempt 1 stalls, attempt 2 is cut
    // by the budget at ~150 ms, attempt 3 is never made.
    await expect(review(provider(), events, 450)).rejects.toThrow(
      /^Review time budget of 0\.45 s used up: 2 attempts: #1 stalled after [\d.]+ s, #2 cut by the budget after [\d.]+ s$/,
    );
    expect(fake.requests).toHaveLength(2);
  });

  it('a client error (401) is not retried', async () => {
    await start([{ kind: 'status', status: 401 }, { kind: 'ok' }]);
    const events: ReviewEvent[] = [];

    await expect(review(provider(), events)).rejects.toThrow(/401/);
    expect(fake.requests).toHaveLength(1);
  });
});
