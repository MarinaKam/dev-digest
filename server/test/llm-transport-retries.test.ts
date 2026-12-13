import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

/**
 * `transportRetries` on a StructuredRequest: 0 means one transport attempt,
 * unset keeps `withRetry`'s default (retry a 5xx). The SDK client is stubbed.
 */

const schema = z.object({ ok: z.boolean() });
const serverError = Object.assign(new Error('upstream failed'), { status: 500 });

function request(extra: { transportRetries?: number } = {}) {
  return {
    model: 'gpt-4o',
    messages: [{ role: 'user' as const, content: 'hi' }],
    schema,
    schemaName: 'probe',
    ...extra,
  };
}

const openAiAnswer = {
  choices: [{ message: { content: '{"ok":true}' } }],
  usage: { prompt_tokens: 1, completion_tokens: 1 },
};
const anthropicAnswer = {
  content: [{ type: 'tool_use', id: 't1', name: 'probe', input: { ok: true } }],
  usage: { input_tokens: 1, output_tokens: 1 },
};

function openAi(create: ReturnType<typeof vi.fn>): OpenAIProvider {
  const provider = new OpenAIProvider('test-key');
  (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };
  return provider;
}

function anthropic(create: ReturnType<typeof vi.fn>): AnthropicProvider {
  const provider = new AnthropicProvider('test-key');
  (provider as unknown as { client: unknown }).client = { messages: { create } };
  return provider;
}

describe.each([
  ['OpenAIProvider', openAi, openAiAnswer],
  ['AnthropicProvider', anthropic, anthropicAnswer],
] as const)('%s transportRetries', (_name, make, answer) => {
  it('0: a 500 is one request and the error is thrown', async () => {
    const create = vi.fn().mockRejectedValue(serverError);

    await expect(make(create).completeStructured(request({ transportRetries: 0 }))).rejects.toThrow(
      'upstream failed',
    );

    expect(create).toHaveBeenCalledTimes(1);
    // The SDK's own retries are switched off for that call.
    expect(create.mock.calls[0]?.[1]).toEqual({ maxRetries: 0 });
  });

  it('1: a 500 is retried once', async () => {
    const create = vi.fn().mockRejectedValueOnce(serverError).mockResolvedValue(answer);

    const res = await make(create).completeStructured(request({ transportRetries: 1 }));

    expect(res.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('unset: a 500 is retried as before', async () => {
    const create = vi.fn().mockRejectedValueOnce(serverError).mockResolvedValue(answer);

    const res = await make(create).completeStructured(request());

    expect(res.data).toEqual({ ok: true });
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]?.[1]).toBeUndefined();
  });
});
