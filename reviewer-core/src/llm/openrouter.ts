import OpenAI from 'openai';
import type {
  LLMProvider,
  ModelInfo,
  CompletionRequest,
  CompletionResult,
  ReasoningEffort,
  StructuredResult,
} from '@devdigest/shared';
import { StructuredOutputError } from '@devdigest/shared';
import { toJsonSchema, parseWithRepair } from './structured.js';
import {
  DEFAULT_ATTEMPT_TIMEOUT_MS,
  DEFAULT_MAX_ATTEMPTS,
  DEFAULT_RETRY_BACKOFF_MS,
  withAttempts,
} from './attempts.js';
import {
  DEFAULT_FIRST_TEXT_TIMEOUT_MS,
  DEFAULT_SILENCE_TIMEOUT_MS,
  readCompletionStream,
  type StreamableRequest,
} from './stream.js';

/**
 * The single OpenAI-compatible structured provider, owned by the engine because
 * BOTH consumers need it: the CI runner (the GitHub Action runs reviewer-core
 * directly) and the studio server's openrouter path. Centralizing it here means
 * session grouping, the no-choices guard, request timeouts, and the
 * parse-with-repair loop live in ONE place instead of being duplicated.
 *
 * OpenRouter is OpenAI-compatible, so we drive it with the OpenAI SDK pointed at
 * its baseURL. Only completeStructured is needed by reviewPullRequest; the rest
 * are stubs. Cost attribution is INJECTED (`estimateCost`) so the engine stays
 * free of a pricing table — the server passes its own, the runner passes none.
 */

const NOT_SUPPORTED = 'OpenRouterProvider only implements completeStructured';

/**
 * Reasoning models whose published default effort is sent explicitly. OpenRouter
 * spreads one model over several hosts, and a host may skip reasoning when the
 * request does not mention it: the same review then comes back in 2 s, nearly
 * empty, and reads as "no findings". The value is the model's `default_effort`
 * from OpenRouter's `/models`, so it states the default and does not raise it.
 */
const DEFAULT_EFFORT = new Map<string, ReasoningEffort>([['deepseek/deepseek-v4-flash', 'high']]);

/**
 * An option that would break the attempt loop is rejected, not clamped: a NaN
 * limit or a negative retry count is a config mistake, and clamping it would
 * hide the mistake while the provider runs with a value nobody chose.
 */
function checkedOption(name: string, value: number, valid: boolean, rule: string): number {
  if (!valid) throw new RangeError(`OpenRouterProvider: ${name} must be ${rule}, got ${value}`);
  return value;
}

export interface OpenRouterProviderOptions {
  /** OpenAI-compatible base URL (default: OpenRouter). */
  baseURL?: string;
  /** Provider id for traces/gating (default 'openrouter'). */
  id?: 'openai' | 'openrouter';
  /** Wait for the response headers (ms); the SDK's own timer, headers only. */
  timeoutMs?: number;
  /**
   * Extra transport attempts after the first (default 2, i.e. 3 in total) on a
   * stall, a network error, 408/409/429 or 5xx. The SDK's own retries are off:
   * this provider's loop (`attempts.ts`) is the only one that retries.
   */
  maxRetries?: number;
  /** Time limit of one non-streaming attempt, headers and body together (default 180 s). */
  attemptTimeoutMs?: number;
  /** Streaming: the first answer or reasoning text must arrive within this (default 180 s). */
  firstTextTimeoutMs?: number;
  /** Streaming: the longest pause without new text once text has started (default 60 s). */
  silenceTimeoutMs?: number;
  /** Pause before retry n is n × this (default 2 s). */
  retryBackoffMs?: number;
  /** Injected cost estimator; returns USD or null when the model is unknown. */
  estimateCost?: (model: string, tokensIn: number, tokensOut: number) => number | null;
}

export class OpenRouterProvider implements LLMProvider {
  readonly id: 'openai' | 'openrouter';
  private client: OpenAI;
  private baseURL: string;
  private apiKey: string;
  private estimateCost?: OpenRouterProviderOptions['estimateCost'];
  private maxAttempts: number;
  private attemptTimeoutMs: number;
  private firstTextTimeoutMs: number;
  private silenceTimeoutMs: number;
  private retryBackoffMs: number;

  constructor(apiKey: string, opts: OpenRouterProviderOptions = {}) {
    this.id = opts.id ?? 'openrouter';
    this.apiKey = apiKey;
    this.baseURL = opts.baseURL ?? 'https://openrouter.ai/api/v1';
    this.estimateCost = opts.estimateCost;
    const maxRetries = opts.maxRetries ?? DEFAULT_MAX_ATTEMPTS - 1;
    this.maxAttempts =
      checkedOption('maxRetries', maxRetries, Number.isInteger(maxRetries) && maxRetries >= 0, 'an integer >= 0') + 1;
    const checkedLimit = (name: string, value: number) =>
      checkedOption(name, value, Number.isFinite(value) && value > 0, 'a finite number > 0');
    this.attemptTimeoutMs = checkedLimit('attemptTimeoutMs', opts.attemptTimeoutMs ?? DEFAULT_ATTEMPT_TIMEOUT_MS);
    this.firstTextTimeoutMs = checkedLimit(
      'firstTextTimeoutMs',
      opts.firstTextTimeoutMs ?? DEFAULT_FIRST_TEXT_TIMEOUT_MS,
    );
    this.silenceTimeoutMs = checkedLimit('silenceTimeoutMs', opts.silenceTimeoutMs ?? DEFAULT_SILENCE_TIMEOUT_MS);
    const retryBackoffMs = opts.retryBackoffMs ?? DEFAULT_RETRY_BACKOFF_MS;
    this.retryBackoffMs = checkedOption(
      'retryBackoffMs',
      retryBackoffMs,
      Number.isFinite(retryBackoffMs) && retryBackoffMs >= 0,
      'a finite number >= 0',
    );
    this.client = new OpenAI({
      apiKey,
      baseURL: this.baseURL,
      timeout: opts.timeoutMs ?? 90_000,
      // The SDK would retry a header timeout inside one attempt's time limit,
      // hidden from the run log; `withAttempts` retries instead.
      maxRetries: 0,
    });
  }

  async completeStructured<T>(req: StreamableRequest<T>): Promise<StructuredResult<T>> {
    const jsonSchema = toJsonSchema(req.schema, req.schemaName);
    const maxRetries = req.maxRetries ?? 2;
    // A per-call transport override; unset keeps the constructor default.
    const maxAttempts =
      req.transportRetries === undefined
        ? this.maxAttempts
        : checkedOption(
            'transportRetries',
            req.transportRetries,
            Number.isInteger(req.transportRetries) && req.transportRetries >= 0,
            'an integer >= 0',
          ) + 1;
    const defaultEffort = DEFAULT_EFFORT.get(req.model);
    const reasoning = req.reasoning ?? (defaultEffort ? { effort: defaultEffort } : undefined);
    const messages = [...req.messages];
    let tokensIn = 0;
    let tokensOut = 0;
    let costFromApi: number | null = null;
    let reasoningTokens: number | null = null;
    let lastRaw = '';

    for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
      const body: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming = {
        model: req.model,
        messages,
        temperature: req.temperature ?? 0,
        ...(req.maxTokens ? { max_tokens: req.maxTokens } : {}),
        response_format: {
          type: 'json_schema',
          json_schema: { name: req.schemaName, schema: jsonSchema.schema, strict: true },
        },
        // OpenRouter session grouping — extra body field (spread is exempt from
        // excess-property checks). Only sent when talking to OpenRouter.
        ...(this.id === 'openrouter' && req.sessionId ? { session_id: req.sessionId } : {}),
        // OpenRouter usage accounting — ask it to return the REAL generation
        // cost (USD) in `usage.cost`, instead of estimating from a price book.
        ...(this.id === 'openrouter' ? { usage: { include: true } } : {}),
        // OpenRouter reasoning control (e.g. effort 'none'); other providers never get it.
        ...(this.id === 'openrouter' && reasoning ? { reasoning } : {}),
      };
      // Transport retries (stall, network, 5xx) resend this same request; an
      // answer that fails the schema is the reprompt below, not a retry here.
      const res = await withAttempts(
        (signal) =>
          req.stream ? this.createStreamed(body, signal) : this.client.chat.completions.create(body, { signal }),
        {
          attemptTimeoutMs: req.stream ? null : this.attemptTimeoutMs,
          maxAttempts,
          backoffMs: this.retryBackoffMs,
          ...(req.signal ? { budget: req.signal } : {}),
          ...(req.onAttempt ? { onAttempt: req.onAttempt } : {}),
        },
      );

      // OpenRouter can return HTTP 200 with no `choices` (an upstream provider
      // error / moderation / free-tier limit in the body) — surface it.
      const choice = res.choices?.[0];
      if (!choice) {
        const errMsg = (res as unknown as { error?: { message?: string } }).error?.message;
        throw new Error(`OpenRouter returned no choices for ${req.schemaName}${errMsg ? `: ${errMsg}` : ''}`);
      }
      lastRaw = choice.message?.content ?? '';
      tokensIn += res.usage?.prompt_tokens ?? 0;
      tokensOut += res.usage?.completion_tokens ?? 0;
      // `usage.cost` is an OpenRouter extension (USD), absent from the OpenAI SDK type.
      const apiCost = (res.usage as { cost?: number } | null | undefined)?.cost;
      if (typeof apiCost === 'number') costFromApi = (costFromApi ?? 0) + apiCost;
      // Reasoning tokens are already inside `completion_tokens`; null = never reported.
      const reasoned = res.usage?.completion_tokens_details?.reasoning_tokens;
      if (typeof reasoned === 'number') reasoningTokens = (reasoningTokens ?? 0) + reasoned;

      const parsed = parseWithRepair(req.schema, lastRaw);
      if (parsed.ok) {
        return {
          data: parsed.data,
          model: req.model,
          tokensIn,
          tokensOut,
          costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
          reasoningTokens,
          raw: lastRaw,
          attempts: attempt,
        };
      }
      messages.push({ role: 'assistant', content: lastRaw });
      messages.push({ role: 'user', content: parsed.repromptMessage });
    }
    throw new StructuredOutputError(
      `OpenRouter structured output failed schema validation for ${req.schemaName}`,
      {
        tokensIn,
        tokensOut,
        costUsd: costFromApi ?? this.estimateCost?.(req.model, tokensIn, tokensOut) ?? null,
        attempts: maxRetries + 1,
      },
    );
  }

  /** One streaming attempt of `body`, read to its end into the non-streaming response shape. */
  private createStreamed(
    body: OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
    signal: AbortSignal,
  ): Promise<OpenAI.Chat.ChatCompletion> {
    const limits = { firstTextMs: this.firstTextTimeoutMs, silenceMs: this.silenceTimeoutMs };
    return readCompletionStream(
      async (streamSignal) => {
        const { data, response } = await this.client.chat.completions
          .create(
            // Without `include_usage` an OpenAI-compatible stream carries no usage at all.
            { ...body, stream: true, stream_options: { include_usage: true } },
            // The header wait is part of the first-text limit, so the SDK's shorter one must not cut it.
            { signal: streamSignal, timeout: limits.firstTextMs + 1_000 },
          )
          .withResponse();
        return { chunks: data, response };
      },
      signal,
      limits,
    );
  }

  /**
   * List models with pricing from the OpenRouter `/models` endpoint (the OpenAI
   * SDK's models.list strips the `pricing` field, so we fetch raw). Prices are
   * converted from per-token to USD per 1M tokens; cheapest output first.
   */
  async listModels(): Promise<ModelInfo[]> {
    const res = await fetch(`${this.baseURL}/models`, {
      headers: { Authorization: `Bearer ${this.apiKey}` },
    });
    if (!res.ok) throw new Error(`OpenRouter /models returned ${res.status}`);
    const json = (await res.json()) as {
      data?: Array<{
        id: string;
        name?: string;
        context_length?: number;
        pricing?: { prompt?: string; completion?: string };
      }>;
    };
    const models: ModelInfo[] = (json.data ?? []).map((m) => {
      const prompt = Number(m.pricing?.prompt);
      const completion = Number(m.pricing?.completion);
      // OpenRouter uses -1 as a sentinel for variable-priced router pseudo-models
      // (openrouter/auto etc.) — treat negatives as "unknown" so they don't show
      // as $-1000000 and don't sort to the top of the cheapest list.
      const pricing =
        Number.isFinite(prompt) && Number.isFinite(completion) && prompt >= 0 && completion >= 0
          ? { promptPerM: prompt * 1_000_000, completionPerM: completion * 1_000_000 }
          : null;
      return {
        id: m.id,
        provider: 'openrouter' as const,
        label: m.name ?? null,
        pricing,
        contextLength: m.context_length ?? null,
      };
    });
    return models.sort(
      (a, b) => (a.pricing?.completionPerM ?? Infinity) - (b.pricing?.completionPerM ?? Infinity),
    );
  }
  async complete(_req: CompletionRequest): Promise<CompletionResult> {
    throw new Error(NOT_SUPPORTED);
  }
  async embed(_texts: string[]): Promise<number[][]> {
    throw new Error(NOT_SUPPORTED);
  }
}
