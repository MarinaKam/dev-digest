import type OpenAI from 'openai';
import type { StructuredRequest } from '@devdigest/shared';

/**
 * Reads a chat-completion stream (SSE) into the response shape the provider
 * parses today, and watches it for silence.
 *
 * A non-streaming attempt is cut after one fixed time, so a model that is
 * still thinking looks the same as a dead connection. Here a live stream is
 * never cut for its length: an attempt ends only when no first text arrives
 * within `firstTextMs`, when no new text arrives for `silenceMs` after text has
 * started, on a network error, or when the caller's signal aborts.
 *
 * Progress means new answer text or new reasoning text. An SSE comment (the
 * SDK decoder drops it), a keep-alive or a delta with no text is not progress.
 * Text is only counted and concatenated here, never logged. Known limit: for an
 * event that is complete but not valid JSON, the SDK itself prints that event to
 * stderr before it throws (openai 4.104 `streaming.js:38`).
 */

/** No first text (answer or reasoning) this long after the request starts ends the attempt. */
export const DEFAULT_FIRST_TEXT_TIMEOUT_MS = 180_000;
/** After text has started, this long without new text ends the attempt. */
export const DEFAULT_SILENCE_TIMEOUT_MS = 60_000;

/**
 * A request whose answer may be streamed. Engine-internal, not part of the shared
 * contract: only the review call sets it and only `OpenRouterProvider` reads it;
 * any other provider ignores the field. A streaming attempt has no total limit of
 * its own, so the caller also passes its budget as `signal`.
 */
export interface StreamableRequest<T> extends StructuredRequest<T> {
  stream?: boolean;
}

export interface StreamLimits {
  firstTextMs: number;
  silenceMs: number;
}

/** A watchdog limit was hit; the attempt is a stall and is retried. */
export class StreamStallError extends Error {
  constructor(
    readonly kind: 'no-first-text' | 'silent',
    readonly limitMs: number,
    readonly charsReceived: number,
  ) {
    super(kind === 'no-first-text' ? 'no first text' : 'silent');
    this.name = 'StreamStallError';
  }
}

/** The stream ended without its finish marker; treated as a network error. */
export class StreamEndedError extends Error {
  constructor(readonly charsReceived: number) {
    super('The response stream ended before its end');
    this.name = 'StreamEndedError';
  }
}

const CHARS = Symbol.for('devdigest.stream.charsReceived');

/** Characters of text received before `err` ended the attempt; null when unknown. */
export function charsReceivedOf(err: unknown): number | null {
  if (err instanceof StreamStallError || err instanceof StreamEndedError) return err.charsReceived;
  const n = (err as { [CHARS]?: unknown } | null)?.[CHARS];
  return typeof n === 'number' ? n : null;
}

/** Remember on a foreign error how much text had arrived (read by `charsReceivedOf`). */
function tagChars(err: unknown, chars: number): void {
  if (err && typeof err === 'object' && Object.isExtensible(err)) {
    try {
      (err as { [CHARS]?: number })[CHARS] = chars;
    } catch {
      // A frozen or exotic error: the detail just omits the count.
    }
  }
}

/** What the reader needs of the opened response: the chunks, and the body for a non-SSE answer. */
export interface OpenedStream {
  chunks: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;
  response: { headers: { get(name: string): string | null }; json(): Promise<unknown> };
}

/** Text fields of a delta; `reasoning` and `reasoning_details` are OpenRouter extensions. */
interface TextDelta {
  content?: string | null;
  reasoning?: string | null;
  reasoning_details?: Array<{ text?: unknown; summary?: unknown }> | null;
}

/** Characters of new answer or reasoning text in one delta. */
function textLength(delta: TextDelta | undefined): number {
  if (!delta) return 0;
  let n = typeof delta.content === 'string' ? delta.content.length : 0;
  if (typeof delta.reasoning === 'string' && delta.reasoning.length > 0) {
    // `reasoning_details` repeats the same text; count it once.
    return n + delta.reasoning.length;
  }
  if (Array.isArray(delta.reasoning_details)) {
    for (const d of delta.reasoning_details) {
      if (typeof d?.text === 'string') n += d.text.length;
      if (typeof d?.summary === 'string') n += d.summary.length;
    }
  }
  return n;
}

/**
 * Open the request and read it to its end. `open` receives the signal to hand
 * to the HTTP call; it fires on the caller's `signal` and on a watchdog stall.
 * The first-text limit starts now, so it also covers connecting and the wait
 * for the response headers.
 */
export async function readCompletionStream(
  open: (signal: AbortSignal) => Promise<OpenedStream>,
  signal: AbortSignal,
  limits: StreamLimits,
): Promise<OpenAI.Chat.ChatCompletion> {
  const inner = new AbortController();
  const combined = AbortSignal.any([signal, inner.signal]);
  let chars = 0;
  // Assigned in the timer callback; the cast stops TS narrowing it to `null`.
  let stall = null as StreamStallError | null;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const arm = () => {
    clearTimeout(timer);
    const kind = chars > 0 ? 'silent' : 'no-first-text';
    const limitMs = chars > 0 ? limits.silenceMs : limits.firstTextMs;
    timer = setTimeout(() => {
      stall = new StreamStallError(kind, limitMs, chars);
      inner.abort(stall);
    }, limitMs);
  };

  arm();
  try {
    const { chunks, response } = await open(combined);

    // A provider that ignores `stream: true` answers with one JSON body.
    if ((response.headers.get('content-type') ?? '').includes('application/json')) {
      return (await response.json()) as OpenAI.Chat.ChatCompletion;
    }

    let seenChunk = false;
    let seenChoice = false;
    let finishReason: OpenAI.Chat.ChatCompletion.Choice['finish_reason'] | null = null;
    let content = '';
    let first: OpenAI.Chat.ChatCompletionChunk | undefined;
    let usage: OpenAI.Chat.ChatCompletionChunk['usage'];

    for await (const chunk of chunks) {
      seenChunk = true;
      first ??= chunk;
      if (chunk.usage) usage = chunk.usage;
      const choice = chunk.choices?.find((c) => (c.index ?? 0) === 0);
      if (!choice) continue;
      seenChoice = true;
      const delta = choice.delta as TextDelta | undefined;
      if (typeof delta?.content === 'string') content += delta.content;
      if (choice.finish_reason) finishReason = choice.finish_reason;
      const n = textLength(delta);
      if (n > 0) {
        chars += n;
        arm();
      }
    }

    // The SDK ends the iteration quietly on an abort, so look at why it ended.
    if (stall) throw stall;
    if (combined.aborted) throw combined.reason;
    if (!seenChunk) throw new StreamEndedError(chars);
    if (seenChoice && !finishReason) throw new StreamEndedError(chars);
    // `error` is an OpenRouter value, absent from the SDK type.
    if ((finishReason as string | null) === 'error') throw new Error('The provider ended the stream with an error');

    return {
      id: first?.id ?? '',
      object: 'chat.completion',
      created: first?.created ?? 0,
      model: first?.model ?? '',
      choices: seenChoice
        ? [
            {
              index: 0,
              message: { role: 'assistant', content, refusal: null },
              finish_reason: finishReason ?? 'stop',
              logprobs: null,
            },
          ]
        : [],
      ...(usage ? { usage } : {}),
    } as OpenAI.Chat.ChatCompletion;
  } catch (err) {
    // A stall aborted the request, so the SDK reports an abort; the stall is the cause.
    if (stall) throw stall;
    // An event that is not valid JSON: the stream is broken, so it is read again.
    if (err instanceof SyntaxError) throw new StreamEndedError(chars);
    if (chars > 0) tagChars(err, chars);
    throw err;
  } finally {
    clearTimeout(timer);
  }
}
