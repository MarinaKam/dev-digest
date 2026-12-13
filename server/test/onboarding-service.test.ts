/**
 * OnboardingService with fakes: facade, secrets, model, tokenizer, logger and
 * the repository. No Postgres (the route and table behaviour is in
 * `onboarding.it.test.ts`).
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StructuredOutputError, type LLMProvider, type OnboardingTour } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import { OnboardingService } from '../src/modules/onboarding/service.js';
import type { StoredTourRow } from '../src/modules/onboarding/types.js';
import type { Container } from '../src/platform/container.js';
import { ConfigError } from '../src/platform/errors.js';

const REPO = { id: 'r1', fullName: 'acme/shop', clonePath: '/clone' };
const SHA = 'sha-1';

const ranked = Array.from({ length: 12 }, (_, i) => ({
  path: `src/f${i}.ts`,
  pagerank: 0.5 - i * 0.01,
  hotness: 0,
  rank: 0.5 - i * 0.01,
  percentile: i + 1,
}));
const facts = {
  languages: [{ name: 'TypeScript', files: 12 }],
  manifests: ['package.json'],
  dependencies: ['fastify'],
  folders: [{ path: 'src', files: 12 }],
  commands: [{ command: 'pnpm dev', source: 'package.json' }],
  routes: [],
};
const narrative = {
  architecture: { body: 'A small shop.', diagram: null },
  critical_paths: [{ path: 'src/f0.ts', why: 'entry' }],
  how_to_run: [{ command: 'pnpm dev', note: 'starts it' }],
  guided_reading: [{ path: 'src/f1.ts', why: 'core' }],
  first_tasks: [{ title: 'Add a test', scope: 'src', complexity: 'Low' }],
};

interface Setup {
  index?: Record<string, unknown>;
  rankedRows?: typeof ranked;
  secrets?: Record<string, string | undefined>;
  llm?: LLMProvider;
  override?: { provider: string; model: string };
}

function setup(opts: Setup = {}) {
  const enqueue = vi.fn();
  const info = vi.fn();
  const error = vi.fn();
  const llm = opts.llm ?? new MockLLMProvider('openai', { structured: narrative });
  const secrets = opts.secrets ?? { OPENROUTER_API_KEY: 'k' };
  const container = {
    db: {},
    jobs: { enqueue },
    reposRepo: { getById: vi.fn(async (_ws: string, id: string) => (id === REPO.id ? REPO : undefined)) },
    repoIntel: {
      getIndexState: vi.fn(async () => ({
        status: 'full',
        filesIndexed: 12,
        filesSkipped: 1,
        filesBounded: 0,
        lastIndexedSha: SHA,
        hasState: true,
        ...opts.index,
      })),
      getRankedFiles: vi.fn(async () => opts.rankedRows ?? ranked),
      getCriticalPaths: vi.fn(async () => [['src/f0.ts', 'src/f1.ts']]),
      getRepoFacts: vi.fn(async () => facts),
    },
    secrets: { get: vi.fn(async (key: string) => secrets[key]) },
    tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
    featureModelOverride: vi.fn(async () => opts.override),
    llm: vi.fn(async () => llm),
  };
  let stored: StoredTourRow | null = null;
  const svc = new OnboardingService(container as unknown as Container, { info, error });
  (svc as unknown as { repo: unknown }).repo = {
    get: async () => stored,
    upsert: async (repoId: string, tour: OnboardingTour) => {
      stored = { repoId, tour, generatedAt: new Date(tour.generated_at) };
    },
  };
  const run = async () => {
    const { done } = await svc.start('ws', REPO.id);
    await done;
    return stored as StoredTourRow | null;
  };
  return { svc, run, llm, info, error, enqueue, container, stored: () => stored };
}

/** A model that fails with the given error. */
function failing(err: Error): LLMProvider & { calls: number } {
  const p = new MockLLMProvider('openai');
  const out = Object.assign(p, { calls: 0 });
  out.completeStructured = async () => {
    out.calls += 1;
    throw err;
  };
  return out as unknown as LLMProvider & { calls: number };
}

beforeEach(() => vi.clearAllMocks());

describe('onboarding generation', () => {
  it('a full index makes one call with the Onboarding Tour model and no retries (AC-14, AC-13)', async () => {
    const t = setup();
    const row = await t.run();
    const mock = t.llm as MockLLMProvider;
    expect(mock.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    const req = mock.calls[0]?.req as Record<string, unknown>;
    expect(req.model).toBe('deepseek/deepseek-v4-flash');
    expect(req.maxRetries).toBe(0);
    expect(req.maxTokens).toBe(8000);
    expect(req.transportRetries).toBe(0);
    expect(req.reasoning).toEqual({ effort: 'none' });
    expect(req.timeoutMs).toBe(120_000);
    expect(req.signal).toBeInstanceOf(AbortSignal);
    expect(row?.tour.outcome).toBe('narrative');
    expect(row?.tour.llm_calls).toBe(1);
    expect(row?.tour.index_sha).toBe(SHA);
    expect(t.enqueue).not.toHaveBeenCalled();
  });

  it('uses the workspace override, not another provider (AC-14)', async () => {
    const t = setup({ override: { provider: 'openai', model: 'gpt-4.1' }, secrets: { OPENAI_API_KEY: 'k' } });
    await t.run();
    expect(t.container.llm).toHaveBeenCalledWith('openai');
    const req = (t.llm as MockLLMProvider).calls[0]?.req as { model: string } | undefined;
    expect(req?.model).toBe('gpt-4.1');
  });

  it('logs the input estimate (AC-18) and the dropped items (AC-15)', async () => {
    const llm = new MockLLMProvider('openai', {
      structured: { ...narrative, guided_reading: [{ path: 'nope.ts', why: 'x' }, { path: 'src/f1.ts', why: 'y' }] },
    });
    const t = setup({ llm });
    await t.run();
    const record = t.info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(record.items_dropped).toBe(1);
    expect(typeof record.tokens_estimate).toBe('number');
    expect(record.tokens_estimate as number).toBeGreaterThan(0);
  });

  it('logs the reasoning tokens of the call, null when the provider reports none', async () => {
    const reported = setup({ llm: new MockLLMProvider('openai', { structured: narrative, reasoningTokens: 12 }) });
    await reported.run();
    const first = reported.info.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(first?.reasoning_tokens).toBe(12);
    const silent = setup();
    await silent.run();
    const second = silent.info.mock.calls[0]?.[0] as Record<string, unknown> | undefined;
    expect(second?.reasoning_tokens).toBeNull();
  });

  it('writes exactly one record with the fixed fields and no prompt text (AC-27)', async () => {
    const t = setup();
    await t.run();
    expect(t.info).toHaveBeenCalledTimes(1);
    const record = t.info.mock.calls[0]?.[0] as Record<string, unknown>;
    for (const key of ['repo', 'model', 'llm_calls', 'tokens_in', 'tokens_out', 'cost_usd', 'duration_ms', 'items_dropped', 'outcome']) {
      expect(record).toHaveProperty(key);
    }
    expect(record.repo).toBe('acme/shop');
    expect(record.outcome).toBe('ok');
    const text = JSON.stringify(record);
    expect(text).not.toContain('src/f0.ts');
    expect(text).not.toContain('A small shop');
  });
});

describe('degraded index', () => {
  it.each(['degraded', 'failed'])('a %s index makes no call (AC-19)', async (status) => {
    const t = setup({ index: { status } });
    const row = await t.run();
    expect((t.llm as MockLLMProvider).calls).toHaveLength(0);
    expect(row?.tour.outcome).toBe('skeleton');
    expect(row?.tour.degraded_reason).toBe('index_not_full');
    expect(row?.tour.llm_calls).toBe(0);
  });

  it('a partial index without rank rows makes no call (AC-19)', async () => {
    const t = setup({ index: { status: 'partial', partialReason: 'soft_budget' }, rankedRows: [] });
    const row = await t.run();
    expect((t.llm as MockLLMProvider).calls).toHaveLength(0);
    expect(row?.tour.degraded_reason).toBe('no_rank');
  });

  it('a partial index with rank rows makes one call and keeps the partial reason (AC-19a)', async () => {
    const t = setup({ index: { status: 'partial', partialReason: 'soft_budget' } });
    const row = await t.run();
    expect((t.llm as MockLLMProvider).calls).toHaveLength(1);
    expect(row?.tour.index_status).toBe('partial');
    expect(row?.tour.index_partial_reason).toBe('soft_budget');
    expect(row?.tour.outcome).toBe('narrative');
  });
});

describe('model errors (AC-20)', () => {
  const timeout = Object.assign(new Error('aborted'), { name: 'TimeoutError' });
  it.each([
    ['llm_failed', new Error('boom: sk-secret'), 1],
    ['llm_timeout', timeout, 1],
    ['llm_invalid_output', new Error('schema validation failed'), 1],
  ] as const)('%s counts one call', async (reason, err, calls) => {
    const llm = failing(err);
    const t = setup({ llm });
    const row = await t.run();
    expect(row?.tour.outcome).toBe('skeleton');
    expect(row?.tour.degraded_reason).toBe(reason);
    expect(row?.tour.llm_calls).toBe(calls);
    expect(llm.calls).toBe(1);
    expect(JSON.stringify(t.info.mock.calls)).not.toContain('sk-secret');
  });

  it('a paid call that failed the schema keeps its usage in the tour and the log record', async () => {
    const llm = failing(new StructuredOutputError('failed schema validation', { tokensIn: 1177, tokensOut: 3000, costUsd: 0.000593, attempts: 1 }));
    const t = setup({ llm });
    const row = await t.run();
    expect(row?.tour.degraded_reason).toBe('llm_invalid_output');
    expect(row?.tour.llm_calls).toBe(1);
    expect(row?.tour.tokens_in).toBe(1177);
    expect(row?.tour.tokens_out).toBe(3000);
    expect(row?.tour.cost_usd).toBe(0.000593);
    const record = t.info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(record.tokens_in).toBe(1177);
    expect(record.tokens_out).toBe(3000);
    expect(record.cost_usd).toBe(0.000593);
    expect(record.llm_calls).toBe(1);
  });

  it('other errors keep null usage', async () => {
    const t = setup({ llm: failing(new Error('boom')) });
    const row = await t.run();
    expect(row?.tour.tokens_in).toBeNull();
    expect(row?.tour.cost_usd).toBeNull();
  });

  it('a missing key is llm_unavailable with no call', async () => {
    const t = setup({ secrets: {} });
    const row = await t.run();
    expect(row?.tour.degraded_reason).toBe('llm_unavailable');
    expect(row?.tour.llm_calls).toBe(0);
    expect(t.container.llm).not.toHaveBeenCalled();
  });

  it('a provider that cannot be built is llm_unavailable with no call', async () => {
    const t = setup();
    t.container.llm.mockRejectedValueOnce(new ConfigError('no key'));
    const row = await t.run();
    expect(row?.tour.degraded_reason).toBe('llm_unavailable');
    expect(row?.tour.llm_calls).toBe(0);
  });
});

describe('unexpected errors', () => {
  it('keeps the error for the page, stores nothing and frees the repo (EC-8)', async () => {
    const t = setup();
    t.container.repoIntel.getRankedFiles.mockRejectedValueOnce(new Error('db down: secret-detail'));
    const row = await t.run();
    expect(row).toBeNull();
    const view = await t.svc.view('ws', REPO.id);
    expect(view.state).toBe('failed');
    expect(view.error).not.toContain('secret-detail');
    expect(JSON.stringify(t.error.mock.calls)).not.toContain('secret-detail');
    // A new generation clears the error.
    await t.run();
    expect((await t.svc.view('ws', REPO.id)).state).toBe('ready');
  });

  it('ends without a tour when the repo was deleted during the run (EC-9)', async () => {
    const t = setup();
    (t.svc as unknown as { repo: { upsert: () => Promise<void> } }).repo.upsert = async () => {
      t.container.reposRepo.getById.mockResolvedValue(undefined as never);
      throw new Error('foreign key violation');
    };
    const { done } = await t.svc.start('ws', REPO.id);
    await done;
    expect(t.stored()).toBeNull();
    expect(t.info).not.toHaveBeenCalled();
    expect(t.error).not.toHaveBeenCalled();
  });
});
