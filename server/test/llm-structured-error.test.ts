import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { StructuredOutputError } from '@devdigest/shared';
import { OpenAIProvider } from '../src/adapters/llm/openai.js';
import { AnthropicProvider } from '../src/adapters/llm/anthropic.js';

/** A schema failure after the reprompts is paid for: the error carries the usage. */

const request = {
  model: 'gpt-4o',
  messages: [{ role: 'user' as const, content: 'hi' }],
  schema: z.object({ ok: z.boolean() }),
  schemaName: 'probe',
  maxRetries: 1,
};

describe('structured output that never validates', () => {
  it('OpenAI: StructuredOutputError with the summed usage', async () => {
    const create = vi.fn().mockResolvedValue({
      choices: [{ message: { content: 'nope' } }],
      usage: { prompt_tokens: 10, completion_tokens: 5 },
    });
    const provider = new OpenAIProvider('test-key');
    (provider as unknown as { client: unknown }).client = { chat: { completions: { create } } };

    const err = await provider.completeStructured(request).catch((e: unknown) => e);

    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('failed schema validation');
    expect(e.tokensIn).toBe(20);
    expect(e.tokensOut).toBe(10);
    expect(e.attempts).toBe(2);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('Anthropic: StructuredOutputError with the summed usage', async () => {
    const create = vi.fn().mockResolvedValue({
      content: [{ type: 'tool_use', id: 't1', name: 'probe', input: { ok: 'not a boolean' } }],
      usage: { input_tokens: 7, output_tokens: 3 },
    });
    const provider = new AnthropicProvider('test-key');
    (provider as unknown as { client: unknown }).client = { messages: { create } };

    const err = await provider
      .completeStructured({ ...request, model: 'claude-sonnet-4-5' })
      .catch((e: unknown) => e);

    expect(err).toBeInstanceOf(StructuredOutputError);
    const e = err as StructuredOutputError;
    expect(e.message).toContain('failed schema validation');
    expect(e.tokensIn).toBe(14);
    expect(e.tokensOut).toBe(6);
    expect(e.attempts).toBe(2);
  });
});
