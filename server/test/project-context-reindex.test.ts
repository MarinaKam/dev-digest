import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Container } from '../src/platform/container.js';
import { ExternalServiceError } from '../src/platform/errors.js';
import { ProjectContextService } from '../src/modules/project-context/service.js';
import { ProjectContextRepository } from '../src/modules/project-context/repository.js';
import { REINDEX_TIMEOUT_MS } from '../src/modules/project-context/constants.js';

/** The reindex timeout and the join rule, with fake timers and a fake container (no database). */
describe('project-context reindex: timeout and join', () => {
  let sync: ReturnType<typeof vi.fn>;
  let enqueue: ReturnType<typeof vi.fn>;
  let service: ProjectContextService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(ProjectContextRepository.prototype, 'usedByAgents').mockResolvedValue(new Map());
    sync = vi.fn();
    enqueue = vi.fn().mockResolvedValue({ id: 'j', done: Promise.resolve() });
    const container = {
      config: { projectContextGlobs: ['**/docs/**/*.md'] },
      db: {},
      reposRepo: {
        getById: async () => ({ id: 'r1', owner: 'acme', name: 'r', defaultBranch: 'main', clonePath: '/nonexistent' }),
      },
      jobsRepo: { latestByRepo: async () => [] },
      git: { sync },
      jobs: { enqueue },
      tokenizer: { count: () => 0 },
    } as unknown as Container;
    service = new ProjectContextService(container, { info: () => {}, warn: () => {} });
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('a timed-out sync is a 502 and keeps blocking a second sync until it settles', async () => {
    let finish!: () => void;
    sync.mockImplementation(() => new Promise<{ head: string }>((resolve) => (finish = () => resolve({ head: 'x' }))));

    const first = service.reindex('w', 'r1');
    const firstOutcome = first.then(
      () => 'ok',
      (err: unknown) => err,
    );
    await vi.advanceTimersByTimeAsync(REINDEX_TIMEOUT_MS + 1);
    expect(await firstOutcome).toBeInstanceOf(ExternalServiceError);

    // The git process is still running: a new request joins it instead of starting another.
    const second = service.reindex('w', 'r1');
    const secondOutcome = second.then(
      () => 'ok',
      (err: unknown) => err,
    );
    await vi.advanceTimersByTimeAsync(10);
    expect(sync).toHaveBeenCalledTimes(1);
    finish();
    await secondOutcome;

    // Settled: the next request starts a new sync.
    sync.mockResolvedValue({ head: 'y' });
    await service.reindex('w', 'r1');
    expect(sync).toHaveBeenCalledTimes(2);
  });
});

/** The refresh job is best effort: its failure must not fail the reindex or leak a credential. */
describe('project-context reindex: enqueue failure', () => {
  const token = 'ghp_abcdefghijklmnopqrstuvwxyz0123456789';
  let sync: ReturnType<typeof vi.fn>;
  let enqueue: ReturnType<typeof vi.fn>;
  let warn: ReturnType<typeof vi.fn>;
  let service: ProjectContextService;

  beforeEach(() => {
    vi.spyOn(ProjectContextRepository.prototype, 'usedByAgents').mockResolvedValue(new Map());
    sync = vi.fn().mockResolvedValue({ head: 'x' });
    enqueue = vi.fn().mockRejectedValue(new Error(`push failed: https://x-access-token:${token}@github.com/acme/r.git`));
    warn = vi.fn();
    const container = {
      config: { projectContextGlobs: ['**/docs/**/*.md'] },
      db: {},
      reposRepo: {
        getById: async () => ({ id: 'r1', owner: 'acme', name: 'r', defaultBranch: 'main', clonePath: '/nonexistent' }),
      },
      jobsRepo: { latestByRepo: async () => [] },
      git: { sync },
      jobs: { enqueue },
      tokenizer: { count: () => 0 },
    } as unknown as Container;
    service = new ProjectContextService(container, { info: () => {}, warn });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('still resolves with the list, warns once with the repo id and never logs the token', async () => {
    const list = await service.reindex('w', 'r1');

    expect(list).toMatchObject({ docs: [], limited: false });
    expect(sync).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    // The exact record: a string `err` carrying the redaction marker, no other key. A raw Error
    // would serialise to {} and slip past a JSON.stringify check, so the shape is asserted too.
    expect(warn.mock.calls[0]?.[0]).toEqual({ repo_id: 'r1', err: expect.stringContaining('[REDACTED]') });
    expect(warn.mock.calls[0]?.[1]).toBe('project context index refresh not queued');
    expect(JSON.stringify(warn.mock.calls)).not.toContain(token);
  });

  it('releases the in-flight entry: the next reindex starts a new sync', async () => {
    await service.reindex('w', 'r1');
    expect(sync).toHaveBeenCalledTimes(1);

    await service.reindex('w', 'r1');
    expect(sync).toHaveBeenCalledTimes(2);
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
