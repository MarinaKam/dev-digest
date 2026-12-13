import OpenAI from 'openai';
import type { LlmAttempt } from '@devdigest/shared';
import { StreamEndedError, StreamStallError, charsReceivedOf } from './stream.js';

/**
 * Transport attempts of one model request: a fresh time limit per attempt, a
 * retry on a stalled or broken response, and the caller's overall budget.
 *
 * Why this exists: the OpenAI SDK's `timeout` covers only the wait for the
 * response headers (`fetchWithTimeout` clears its timer once they arrive,
 * openai 4.104 `core.js:382-399`). OpenRouter sends the headers early, so a
 * generation that stalls afterwards was never cut and never retried. Here each
 * attempt gets its own `AbortSignal.timeout`, which the SDK forwards to its
 * fetch, so it also ends a body that never finishes. A streaming attempt (the
 * review call) has no such limit: `stream.ts` ends it on silence instead.
 *
 * This is the transport layer only. An answer that is not valid JSON is a
 * separate path (the reprompt loop in `openrouter.ts`).
 */

/**
 * Time limit for ONE non-streaming attempt, headers and body together: room for
 * a slow upstream, and a stall still ends in 3 minutes, not 25.
 */
export const DEFAULT_ATTEMPT_TIMEOUT_MS = 180_000;
/** Transport attempts per request: the first one plus two retries. */
export const DEFAULT_MAX_ATTEMPTS = 3;
/** Pause before retry n is n × this (2 s, then 4 s). */
export const DEFAULT_RETRY_BACKOFF_MS = 2_000;

/** HTTP statuses that the SDK itself would have retried. */
const RETRYABLE_STATUS = new Set([408, 409, 429]);
/** Network error codes of a dropped or timed-out connection. */
const NETWORK_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'ECONNREFUSED',
  'ECONNABORTED',
  'EPIPE',
  'UND_ERR_SOCKET',
  'ERR_STREAM_PREMATURE_CLOSE',
]);
/** The same failures when they arrive only as text (node-fetch's FetchError). */
const NETWORK_TEXT = /socket hang up|invalid response body|premature close|terminated/i;

export interface AttemptOptions {
  /**
   * Time limit of one attempt. `null` = no limit of its own: a streaming
   * request is watched for silence instead (`stream.ts`) and ends only by that,
   * by a network error or by the budget.
   */
  attemptTimeoutMs: number | null;
  maxAttempts: number;
  backoffMs: number;
  /** The caller's overall budget; once aborted, no attempt runs or continues. */
  budget?: AbortSignal;
  onAttempt?: (attempt: LlmAttempt) => void;
}

type Classified = {
  outcome: LlmAttempt['outcome'];
  /** What ended the attempt, without its duration ("stalled", "ECONNRESET"). */
  reason: string;
  retryable: boolean;
  /** Text after the duration, e.g. " (12,400 characters received)". */
  suffix?: string;
};

/** Seconds for a log line: one decimal under 10 s, whole seconds above. */
export function formatSeconds(ms: number): string {
  const s = ms / 1000;
  return `${s < 10 ? s.toFixed(1) : Math.round(s)} s`;
}

/** Run `request` with per-attempt limits and retries; see the file comment. */
export async function withAttempts<R>(
  request: (signal: AbortSignal) => Promise<R>,
  opts: AttemptOptions,
): Promise<R> {
  const done: LlmAttempt[] = [];
  for (let n = 1; n <= opts.maxAttempts; n++) {
    if (opts.budget?.aborted) throw budgetError(opts.budget, done);
    // A fresh limit for every attempt: never reuse the previous one's signal.
    const limit = opts.attemptTimeoutMs === null ? undefined : AbortSignal.timeout(opts.attemptTimeoutMs);
    const signals = [opts.budget, limit].filter((s): s is AbortSignal => s !== undefined);
    const signal = signals.length === 0 ? new AbortController().signal : AbortSignal.any(signals);
    const started = Date.now();
    try {
      const result = await request(signal);
      const ms = Date.now() - started;
      opts.onAttempt?.(record(n, opts, ms, 'answered', `answered in ${formatSeconds(ms)}`, false));
      return result;
    } catch (err) {
      const ms = Date.now() - started;
      const c = classify(err, limit, opts.budget);
      const willRetry = c.retryable && n < opts.maxAttempts;
      const attempt = record(n, opts, ms, c.outcome, `${c.reason} after ${formatSeconds(ms)}${c.suffix ?? ''}`, willRetry);
      done.push(attempt);
      opts.onAttempt?.(attempt);
      if (c.outcome === 'budget') throw budgetError(opts.budget, done);
      if (!c.retryable) throw err;
      if (willRetry) await pause(opts.backoffMs * n, opts.budget);
    }
  }
  throw new Error(`The model did not answer: ${summary(done)}`);
}

function record(
  attempt: number,
  opts: AttemptOptions,
  durationMs: number,
  outcome: LlmAttempt['outcome'],
  detail: string,
  willRetry: boolean,
): LlmAttempt {
  return { attempt, maxAttempts: opts.maxAttempts, durationMs, outcome, detail, willRetry };
}

/** "3 attempts: #1 stalled after 180 s, #2 ECONNRESET after 40 s, …" */
function summary(attempts: LlmAttempt[]): string {
  const list = attempts.map((a) => `#${a.attempt} ${a.detail}`).join(', ');
  return `${attempts.length} attempt${attempts.length === 1 ? '' : 's'}: ${list}`;
}

function budgetError(budget: AbortSignal | undefined, attempts: LlmAttempt[]): Error {
  const reason = budget?.reason;
  const prefix = reason instanceof Error ? reason.message : 'The time budget was used up';
  return new Error(attempts.length > 0 ? `${prefix}: ${summary(attempts)}` : prefix);
}

/** The error mapping: which failures are a stall, a network error, or final. */
function classify(err: unknown, limit: AbortSignal | undefined, budget: AbortSignal | undefined): Classified {
  if (budget?.aborted) return { outcome: 'budget', reason: 'cut by the budget', retryable: false };
  if (err instanceof StreamStallError) {
    const reason = err.kind === 'no-first-text' ? 'no first text' : `silent for ${formatSeconds(err.limitMs)}`;
    return { outcome: 'stalled', reason, retryable: true, ...received(err) };
  }
  if (err instanceof StreamEndedError) {
    return { outcome: 'network', reason: 'stream ended early', retryable: true, ...received(err) };
  }
  if (limit?.aborted || err instanceof OpenAI.APIConnectionTimeoutError) {
    // Defensive re-check: a real AbortSignal cannot flip between these two synchronous
    // reads, but if a signal reports the budget as aborted here, the budget wins.
    if (budget?.aborted) return { outcome: 'budget', reason: 'cut by the budget', retryable: false };
    return { outcome: 'stalled', reason: 'stalled', retryable: true };
  }
  if (err instanceof OpenAI.APIError && typeof err.status === 'number') {
    const retryable = RETRYABLE_STATUS.has(err.status) || err.status >= 500;
    return { outcome: retryable ? 'network' : 'error', reason: `HTTP ${err.status}`, retryable };
  }
  const network = networkReason(err);
  if (network) return { outcome: 'network', reason: network, retryable: true, ...received(err) };
  if (err instanceof OpenAI.APIConnectionError) {
    return { outcome: 'network', reason: 'connection error', retryable: true, ...received(err) };
  }
  if (err instanceof OpenAI.APIError) {
    // An error event inside a stream has no HTTP status. Its text is the provider's own and
    // unbounded, so the attempt names only the code; the thrown error keeps the message.
    const code = typeof err.code === 'number' || /^[\w-]{1,40}$/.test(err.code ?? '') ? ` ${err.code}` : '';
    return { outcome: 'error', reason: `provider error${code}`, retryable: false, ...received(err) };
  }
  return { outcome: 'error', reason: (err as Error)?.message ?? String(err), retryable: false };
}

/** The " (N characters received)" suffix, only when some text had arrived. */
function received(err: unknown): { suffix?: string } {
  const n = charsReceivedOf(err);
  return n ? { suffix: ` (${n.toLocaleString('en-US')} characters received)` } : {};
}

/** The code (or phrase) of a network failure anywhere in the cause chain. */
function networkReason(err: unknown): string | null {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current; depth++) {
    const { code, message, cause } = current as { code?: unknown; message?: unknown; cause?: unknown };
    if (typeof code === 'string' && NETWORK_CODES.has(code)) return code;
    if (typeof message === 'string') {
      const phrase = message.match(NETWORK_TEXT)?.[0];
      if (phrase) return phrase.toLowerCase();
    }
    current = cause;
  }
  return null;
}

/** Wait before a retry; returns early when the budget runs out. */
function pause(ms: number, budget: AbortSignal | undefined): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      budget?.removeEventListener('abort', done);
      resolve();
    }
    budget?.addEventListener('abort', done, { once: true });
  });
}
