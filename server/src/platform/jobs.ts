import PQueue from 'p-queue';
import { withTimeout, withRetry } from './resilience.js';
import { redactSecrets } from './redact.js';

/**
 * JobRunner — async work (clone, PR import, indexing, polling) on a
 * concurrency-limited p-queue, mirrored into the `jobs` table with
 * timeouts + retry/backoff.
 *
 * Handlers are registered by kind. enqueue() inserts a `jobs` row, schedules
 * the handler on the queue, and updates status/attempts/error as it runs.
 */

export type JobHandler = (payload: unknown, ctx: { jobId: string }) => Promise<void>;

/** Where the runner reports a failed job (pino-compatible: `(obj, msg)`). */
export interface JobLogger {
  error(obj: unknown, msg?: string): void;
}

export interface JobRunnerOptions {
  concurrency?: number;
  timeoutMs?: number;
  retries?: number;
  logger?: JobLogger;
}

/** Where the runner records a job's progress. Implemented over the `jobs` table. */
export interface JobStore {
  /** Record a new queued job; returns its id. */
  insertQueued(workspaceId: string, kind: string, payload: unknown): Promise<string>;
  markRunning(jobId: string): Promise<void>;
  setAttempts(jobId: string, attempts: number): Promise<void>;
  markDone(jobId: string): Promise<void>;
  markFailed(jobId: string, error: string): Promise<void>;
}

/** The latest job of a kind for one repo (read model, `JobsRepository.latestByRepo`). */
export interface LatestRepoJob {
  repoId: string;
  status: 'queued' | 'running' | 'done' | 'failed';
  /** Already redacted when it was stored. */
  error: string | null;
  /** Finished at, or scheduled at while it has not finished. */
  at: Date;
  /** The payload's `trigger`: what enqueued the job when it was not the user. */
  trigger: string | null;
}

export interface EnqueuedJob {
  id: string;
  /**
   * Resolves when the job finishes, rejects if it ultimately fails. Awaiting it
   * is optional: the runner already records and logs the failure, so a caller
   * that enqueues and forgets cannot cause an unhandled rejection.
   */
  done: Promise<void>;
}

export class JobRunner {
  private queue: PQueue;
  private handlers = new Map<string, JobHandler>();
  private timeoutMs: number;
  private retries: number;
  private logger?: JobLogger;

  constructor(
    private store: JobStore,
    opts: JobRunnerOptions = {},
  ) {
    this.queue = new PQueue({ concurrency: opts.concurrency ?? 3 });
    this.timeoutMs = opts.timeoutMs ?? 120_000;
    this.retries = opts.retries ?? 2;
    this.logger = opts.logger;
  }

  register(kind: string, handler: JobHandler): void {
    this.handlers.set(kind, handler);
  }

  async enqueue(workspaceId: string, kind: string, payload: unknown): Promise<EnqueuedJob> {
    const handler = this.handlers.get(kind);
    if (!handler) throw new Error(`No job handler registered for kind '${kind}'`);

    const jobId = await this.store.insertQueued(workspaceId, kind, payload);

    const done = this.queue.add(async () => {
      await this.store.markRunning(jobId);
      try {
        await withRetry(
          () =>
            withTimeout(handler(payload, { jobId }), this.timeoutMs).then(() =>
              this.store.setAttempts(jobId, 1),
            ),
          {
            retries: this.retries,
            onRetry: (attempt) => this.store.setAttempts(jobId, attempt),
          },
        );
        await this.store.markDone(jobId);
      } catch (err) {
        await this.store.markFailed(jobId, errorText(err));
        throw err;
      }
    }) as Promise<void>;

    // Every job promise gets a handler here, in the runner, not in its callers:
    // a background job that fails must never crash the process as an unhandled
    // rejection. The handler does not swallow the error for a caller that
    // awaits `done`; that caller still sees it.
    done.catch((err: unknown) => {
      try {
        this.logger?.error({ jobId, kind, err: errorText(err) }, 'background job failed');
      } catch {
        // A broken logger must not turn into the unhandled rejection this prevents.
      }
    });

    return { id: jobId, done };
  }

  /** Wait for the queue to drain (useful in tests). */
  async onIdle(): Promise<void> {
    await this.queue.onIdle();
  }
}

/** The error's message with credentials removed; the error object itself is never stored or logged. */
function errorText(err: unknown): string {
  return redactSecrets(err instanceof Error ? err.message : String(err));
}
