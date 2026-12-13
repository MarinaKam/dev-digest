import { describe, it, expect, afterEach } from 'vitest';
import { JobRunner, type JobStore } from '../src/platform/jobs.js';

/**
 * A background job that fails must never crash the process. Callers enqueue
 * and forget (`add`, `refresh`, `resync`), so the runner itself owns the
 * rejection: it records the failure on the job and logs it, and a caller that
 * does await `done` still sees the error.
 */

const FAKE_TOKEN = 'github_pat_TEST0000000000000000000000_fake';

interface Recorded {
  failed: Map<string, string>;
  done: Set<string>;
}

function memoryStore(overrides: Partial<JobStore> = {}): JobStore & Recorded {
  const failed = new Map<string, string>();
  const done = new Set<string>();
  let n = 0;
  return {
    failed,
    done,
    insertQueued: async () => `job-${++n}`,
    markRunning: async () => {},
    setAttempts: async () => {},
    markDone: async (id) => {
      done.add(id);
    },
    markFailed: async (id, error) => {
      failed.set(id, error);
    },
    ...overrides,
  };
}

function recordingLogger() {
  const errors: { obj: unknown; msg?: string }[] = [];
  return { errors, error: (obj: unknown, msg?: string) => errors.push({ obj, msg }) };
}

/** Collects unhandled rejections raised while `fn` runs and a few ticks after. */
async function unhandledDuring(fn: () => Promise<void>): Promise<unknown[]> {
  const seen: unknown[] = [];
  const listener = (reason: unknown) => seen.push(reason);
  process.on('unhandledRejection', listener);
  try {
    await fn();
    // Node reports an unhandled rejection after the microtask queue drains.
    for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
  } finally {
    process.off('unhandledRejection', listener);
  }
  return seen;
}

describe('JobRunner failure handling', () => {
  let runner: JobRunner | undefined;
  afterEach(async () => {
    await runner?.onIdle();
    runner = undefined;
  });

  it('a failing fire-and-forget job raises no unhandled rejection and is marked failed', async () => {
    const store = memoryStore();
    const logger = recordingLogger();
    const r = new JobRunner(store, { retries: 0, timeoutMs: 1_000, logger });
    runner = r;
    r.register('clone', async () => {
      throw new Error('git clone failed: 403');
    });

    let jobId = '';
    const unhandled = await unhandledDuring(async () => {
      // Exactly what RepoService.add does: enqueue and never look at `done`.
      jobId = (await r.enqueue('ws', 'clone', {})).id;
      await r.onIdle();
    });

    expect(unhandled).toEqual([]);
    expect(store.failed.get(jobId)).toBe('git clone failed: 403');
    expect(logger.errors).toHaveLength(1);
  });

  it('a caller that awaits done still sees the error', async () => {
    runner = new JobRunner(memoryStore(), { retries: 0, timeoutMs: 1_000, logger: recordingLogger() });
    runner.register('index', async () => {
      throw new Error('index failed');
    });
    const job = await runner.enqueue('ws', 'index', {});
    await expect(job.done).rejects.toThrow('index failed');
  });

  it('a store that fails while recording the failure still raises no unhandled rejection', async () => {
    const store = memoryStore({
      markFailed: async () => {
        throw new Error('db down');
      },
    });
    const r = new JobRunner(store, { retries: 0, timeoutMs: 1_000, logger: recordingLogger() });
    runner = r;
    r.register('clone', async () => {
      throw new Error('boom');
    });
    const unhandled = await unhandledDuring(async () => {
      await r.enqueue('ws', 'clone', {});
      await r.onIdle();
    });
    expect(unhandled).toEqual([]);
  });

  it('redacts a token from the recorded and logged error', async () => {
    const store = memoryStore();
    const logger = recordingLogger();
    runner = new JobRunner(store, { retries: 0, timeoutMs: 1_000, logger });
    runner.register('clone', async () => {
      throw new Error(
        `fatal: unable to access 'https://x-access-token:${FAKE_TOKEN}@github.com/o/r.git/': 403 ${FAKE_TOKEN}`,
      );
    });
    const { id } = await runner.enqueue('ws', 'clone', {});
    await runner.onIdle();

    const recorded = store.failed.get(id) ?? '';
    expect(recorded).toContain('github.com/o/r.git');
    expect(recorded).not.toContain(FAKE_TOKEN);
    expect(recorded).not.toContain('x-access-token:');
    expect(JSON.stringify(logger.errors)).not.toContain(FAKE_TOKEN);
  });
});
