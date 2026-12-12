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
