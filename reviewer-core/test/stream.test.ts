import { createServer, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { LlmAttempt } from '@devdigest/shared';
import { MockGitClient } from '../../server/src/adapters/mocks.js';
import { OpenRouterProvider, reviewPullRequest, type ReviewEvent } from '../src/index.js';

/**
 * Streaming answers of the OpenRouter provider against a local HTTP server:
 * the real SDK, node-fetch and SSE decoder, with short injected limits.
 */

const ANSWER = { ok: true, note: 'a short answer split over several chunks' };
const USAGE = {
  prompt_tokens: 100,
  completion_tokens: 20,
  cost: 0.001,
  completion_tokens_details: { reasoning_tokens: 7 },
};

/** Limits with room for a loaded machine: text every STEP_MS is never silent for SILENCE_MS. */
const FIRST_TEXT_MS = 500;
const SILENCE_MS = 300;
const STEP_MS = 60;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** What one request does with its open SSE response. */
type Script = (sse: Sse) => Promise<void> | void;

class Sse {
  constructor(readonly res: ServerResponse) {}
  raw(text: string): void {
    this.res.write(text);
  }
  chunk(delta: object, extra: object = {}): void {
    const choices = [{ index: 0, delta, finish_reason: null, ...extra }];
    this.raw(`data: ${JSON.stringify({ id: 'gen-1', object: 'chat.completion.chunk', created: 0, model: 'm', choices })}\n\n`);
  }
  /** The finish marker, the usage chunk and the end of the stream. */
  finish(usage: object = USAGE): void {
    this.chunk({}, { finish_reason: 'stop' });
    this.raw(`data: ${JSON.stringify({ id: 'gen-1', object: 'chat.completion.chunk', created: 0, model: 'm', choices: [], usage })}\n\n`);
    this.raw('data: [DONE]\n\n');
    this.res.end();
  }
  answer(value: unknown = ANSWER): void {
    this.chunk({ content: JSON.stringify(value) });
    this.finish();
  }
}

let running: Server | null = null;

async function start(queue: Script[]) {
  const bodies: Record<string, unknown>[] = [];
  const closed: number[] = [];
  const server = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (part: Buffer) => parts.push(part));
    req.on('end', () => {
      const index = bodies.push(JSON.parse(Buffer.concat(parts).toString('utf8'))) - 1;
      res.on('close', () => {
        if (!res.writableEnded) closed.push(index);
      });
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.flushHeaders();
      void queue.shift()?.(new Sse(res));
    });
  });
  running = server;
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  const llm = new OpenRouterProvider('test-key', {
    baseURL: `http://127.0.0.1:${port}/api/v1`,
    // Far shorter than the streams below: it must not apply to a streaming attempt.
    attemptTimeoutMs: 100,
    firstTextTimeoutMs: FIRST_TEXT_MS,
    silenceTimeoutMs: SILENCE_MS,
    retryBackoffMs: 0,
  });
  return { llm, bodies, closed };
}

afterEach(async () => {
  const server = running;
  running = null;
  if (!server) return;
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

function ask(llm: OpenRouterProvider, extra: { signal?: AbortSignal; transportRetries?: number; stream?: boolean } = {}) {
  const attempts: LlmAttempt[] = [];
  const result = llm.completeStructured({
    model: 'm',
    schema: z.object({ ok: z.boolean(), note: z.string() }),
    schemaName: 'probe',
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    onAttempt: (a) => attempts.push(a),
    ...extra,
  });
  return { result, attempts };
}

describe('streaming answer: a live stream is never cut', () => {
  it('text that keeps arriving for longer than every limit is answered in one attempt', async () => {
    const text = JSON.stringify(ANSWER);
    const { llm, bodies } = await start([
      async (sse) => {
        const size = Math.ceil(text.length / 12);
        for (let i = 0; i < text.length; i += size) {
          sse.chunk({ content: text.slice(i, i + size) });
          await sleep(STEP_MS);
        }
        sse.finish();
      },
    ]);

    const { result, attempts } = ask(llm);

    expect((await result).data).toEqual(ANSWER);
    expect(bodies).toHaveLength(1);
    expect(attempts).toEqual([expect.objectContaining({ attempt: 1, outcome: 'answered' })]);
    expect(attempts[0]?.durationMs).toBeGreaterThan(FIRST_TEXT_MS);
  });

  it.each([
    ['reasoning', (text: string) => ({ content: '', reasoning: text })],
    ['reasoning_details', (text: string) => ({ reasoning_details: [{ type: 'reasoning.text', text }] })],
  ])('%s text alone counts as progress and stays out of the answer', async (_name, delta) => {
    const { llm, bodies } = await start([
      async (sse) => {
        for (let i = 0; i < 12; i++) {
          sse.chunk(delta('thinking '));
          await sleep(STEP_MS);
        }
        sse.answer();
      },
    ]);

    const res = await ask(llm).result;

    expect(res.data).toEqual(ANSWER);
    expect(res.raw).not.toContain('thinking');
    expect(bodies).toHaveLength(1);
  });
});

describe('streaming answer: what ends an attempt', () => {
  it('silence after some text ends the attempt, and the next one answers', async () => {
    const { llm, bodies } = await start([(sse) => sse.chunk({ content: '{"ok":' }), (sse) => sse.answer()]);

    const { result, attempts } = ask(llm);

    expect((await result).data).toEqual(ANSWER);
    expect(bodies).toHaveLength(2);
    expect(attempts[0]).toMatchObject({ outcome: 'stalled', willRetry: true });
    expect(attempts[0]?.detail).toMatch(/^silent for 0\.3 s after [\d.]+ s \(6 characters received\)$/);
  });

  it('keep-alive comments and empty deltas are not text: the first-text limit ends the attempt', async () => {
    const { llm } = await start([
      async (sse) => {
        for (let i = 0; i < 20 && !sse.res.destroyed; i++) {
          sse.raw(': OPENROUTER PROCESSING\n\n');
          sse.chunk({ role: 'assistant', content: '' });
          await sleep(STEP_MS);
        }
      },
    ]);

    const { result, attempts } = ask(llm, { transportRetries: 0 });

    await expect(result).rejects.toThrow(/^The model did not answer: 1 attempt: #1 no first text after [\d.]+ s$/);
    expect(attempts[0]?.outcome).toBe('stalled');
    expect(attempts[0]?.durationMs).toBeLessThan(FIRST_TEXT_MS + 600);
  });

  it.each<[string, Script]>([
    ['a dropped connection', async (sse) => {
      sse.chunk({ content: JSON.stringify(ANSWER) });
      await sleep(20);
      sse.res.destroy();
    }],
    ['a clean end without the finish marker', (sse) => {
      sse.chunk({ content: JSON.stringify(ANSWER) });
      sse.res.end();
    }],
    ['an end inside an event', (sse) => {
      sse.chunk({ content: JSON.stringify(ANSWER) });
      sse.raw('data: {"id":"gen-1","choi');
      sse.res.end();
    }],
    ['an event that is not valid JSON', (sse) => {
      sse.chunk({ content: JSON.stringify(ANSWER) });
      sse.raw('data: {"id":"gen-1","choi\n\n');
      sse.res.end();
    }],
  ])('%s is retried, and the complete-looking partial text is not used', async (_name, cut) => {
    const second = { ok: false, note: 'from the second attempt' };
    const { llm, bodies } = await start([cut, (sse) => sse.answer(second)]);

    const { result, attempts } = ask(llm);

    expect((await result).data).toEqual(second);
    expect(bodies).toHaveLength(2);
    expect(attempts[0]).toMatchObject({ outcome: 'network', willRetry: true });
    expect(attempts[0]?.detail).toMatch(/characters received/);
  });

  it('an error event surfaces the message of the provider and is not retried', async () => {
    const { llm, bodies } = await start([
      (sse) => {
        sse.raw('data: {"error":{"code":402,"message":"Insufficient credits"}}\n\n');
        sse.res.end();
      },
    ]);

    const { result, attempts } = ask(llm);

    await expect(result).rejects.toThrow(/Insufficient credits/);
    expect(bodies).toHaveLength(1);
    // The attempt goes to the run log, so it names the code and not the provider's own text.
    expect(attempts[0]?.detail).toMatch(/^provider error 402 after [\d.]+ s$/);
  });

  it('the finish reason `error` fails the call: its partial text is not an answer', async () => {
    const { llm, bodies } = await start([
      (sse) => {
        sse.chunk({ content: JSON.stringify(ANSWER) }, { finish_reason: 'error' });
        sse.res.end();
      },
    ]);

    await expect(ask(llm).result).rejects.toThrow(/ended the stream with an error/);
    expect(bodies).toHaveLength(1);
  });

  it('a stream with no choices fails like a body with no choices', async () => {
    const { llm } = await start([
      (sse) => {
        sse.raw(`data: ${JSON.stringify({ id: 'gen-1', choices: [], usage: USAGE })}\n\ndata: [DONE]\n\n`);
        sse.res.end();
      },
    ]);

    await expect(ask(llm).result).rejects.toThrow(/returned no choices for probe/);
  });

  it('the signal of the caller ends the stream at once and closes the connection', async () => {
    const { llm, bodies, closed } = await start([(sse) => sse.chunk({ content: '{' })]);
    const controller = new AbortController();
    setTimeout(() => controller.abort(new Error('Run cancelled')), 100);

    const { result, attempts } = ask(llm, { signal: controller.signal });

    await expect(result).rejects.toThrow(/^Run cancelled: 1 attempt: #1 cut by the budget/);
    expect(attempts[0]?.durationMs).toBeLessThan(SILENCE_MS);
    expect(bodies).toHaveLength(1);
    await expect.poll(() => closed).toEqual([0]);
  });
});

describe('streaming answer: request and usage', () => {
  it('reads tokens, cost and reasoning tokens from the last chunk', async () => {
    const { llm, bodies } = await start([(sse) => sse.answer()]);

    const res = await ask(llm).result;

    expect(res).toMatchObject({ tokensIn: 100, tokensOut: 20, costUsd: 0.001, reasoningTokens: 7 });
    expect(bodies[0]).toMatchObject({ stream: true, stream_options: { include_usage: true }, usage: { include: true } });
  });

  it('a request without `stream` is not streamed and keeps its own time limit', async () => {
    const { llm, bodies } = await start([]);

    await expect(ask(llm, { stream: false, transportRetries: 0 }).result).rejects.toThrow(
      /^The model did not answer: 1 attempt: #1 stalled after [\d.]+ s$/,
    );
    expect(bodies[0]).not.toHaveProperty('stream');
    expect(bodies[0]).not.toHaveProperty('stream_options');
  });

  it('a review asks for a stream, and its run log holds no answer text', async () => {
    const review = { verdict: 'approve', summary: 'private answer text', score: 100, findings: [] };
    const { llm, bodies } = await start([(sse) => sse.chunk({ content: 'private' }), (sse) => sse.answer(review)]);
    const events: ReviewEvent[] = [];

    await reviewPullRequest({
      systemPrompt: 's',
      model: 'm',
      diff: await new MockGitClient().diff(),
      llm,
      onEvent: (e) => events.push(e),
    });

    expect(bodies.map((b) => b.stream)).toEqual([true, true]);
    const lines = events.map((e) => e.msg).filter((m) => m.startsWith('model attempt'));
    expect(lines[0]).toMatch(/^model attempt 1\/3: silent for 0\.3 s after [\d.]+ s \(7 characters received\), retrying$/);
    expect(lines.join('\n')).not.toContain('private');
  });

  it.each(['firstTextTimeoutMs', 'silenceTimeoutMs'])('rejects an invalid %s', (name) => {
    for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => new OpenRouterProvider('test-key', { [name]: value })).toThrow(new RegExp(`^OpenRouterProvider: ${name} `));
    }
  });
});
