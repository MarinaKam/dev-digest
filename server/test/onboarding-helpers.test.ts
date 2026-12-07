import { describe, expect, it } from 'vitest';
import { StructuredOutputError, type OnboardingNarrative } from '@devdigest/shared';
import {
  buildSkeleton,
  classifyLlmError,
  decideCall,
  fitToBudget,
  groundNarrative,
  toLogRecord,
  toTour,
  toView,
} from '../src/modules/onboarding/helpers.js';
import type {
  GenerationOutcome,
  IndexSummary,
  OnboardingFacts,
  RankedFile,
} from '../src/modules/onboarding/types.js';

const count = (text: string): number => Math.ceil(text.length / 4);

const index: IndexSummary = {
  status: 'full',
  lastIndexedSha: 'abc123',
  filesIndexed: 40,
  filesSkipped: 5,
  filesBounded: 3,
  partialReason: null,
};

function ranked(n: number): RankedFile[] {
  return Array.from({ length: n }, (_, i) => ({
    path: `src/f${String(i).padStart(2, '0')}.ts`,
    pagerank: 1,
    hotness: 0,
    rank: 1 - i / 100,
    percentile: i,
  }));
}

function facts(over: Partial<OnboardingFacts> = {}): OnboardingFacts {
  return {
    index,
    ranked: ranked(12),
    chains: [
      ['src/f00.ts', 'src/f01.ts'],
      ['src/f02.ts', 'src/f01.ts', 'src/f03.ts'],
    ],
    repo: {
      languages: [{ name: 'TypeScript', files: 40 }],
      manifests: ['package.json'],
      dependencies: ['fastify', 'zod'],
      folders: [
        { path: 'src', files: 30 },
        { path: 'src/lib', files: 4 },
      ],
      commands: [
        { command: 'npm run dev', source: 'package.json' },
        { command: 'npm test', source: 'package.json' },
      ],
      routes: [{ route: 'GET /health', file: 'src/f00.ts' }],
    },
    ...over,
  };
}

const emptyAnswer: OnboardingNarrative = {
  architecture: { body: 'Overview', diagram: 'flowchart LR\nA-->B' },
  critical_paths: [],
  how_to_run: [],
  guided_reading: [],
  first_tasks: [],
};

describe('decideCall', () => {
  it('degraded and failed → index_not_full, no call (AC-19)', () => {
    expect(decideCall({ status: 'degraded' }, 10)).toEqual({ call: false, reason: 'index_not_full' });
    expect(decideCall({ status: 'failed' }, 10)).toEqual({ call: false, reason: 'index_not_full' });
  });
  it('partial or full without rank rows → no_rank (AC-19, D-plan-3)', () => {
    expect(decideCall({ status: 'partial' }, 0)).toEqual({ call: false, reason: 'no_rank' });
    expect(decideCall({ status: 'full' }, 0)).toEqual({ call: false, reason: 'no_rank' });
  });
  it('full, and partial with rank rows → one call (AC-14, AC-19a)', () => {
    expect(decideCall({ status: 'full' }, 3)).toEqual({ call: true });
    expect(decideCall({ status: 'partial' }, 3)).toEqual({ call: true });
  });
});

describe('buildSkeleton', () => {
  it('leaves out a fact with nothing to show, so the client can say what is missing (AC-22)', () => {
    const f = facts();
    const empty = buildSkeleton({ ...f, repo: { ...f.repo, languages: [], folders: [] } });
    expect(empty[0]?.facts.map((x) => x.label)).toEqual(['manifests', 'dependencies']);
    const none = buildSkeleton({
      ...f,
      repo: { ...f.repo, languages: [], manifests: [], dependencies: [], folders: [] },
    });
    expect(none[0]?.facts).toEqual([]);
  });

  it('has the five sections in the fixed order with no model text (AC-21)', () => {
    const s = buildSkeleton(facts());
    expect(s.map((x) => x.kind)).toEqual([
      'architecture_overview',
      'critical_paths',
      'how_to_run',
      'guided_reading',
      'first_tasks',
    ]);
    expect(s[0]?.facts.map((f) => f.label)).toEqual(['languages', 'manifests', 'dependencies', 'folders']);
    expect(s[0]?.body).toBe('');
    expect(s[4]?.tasks).toEqual([]);
    expect(s.flatMap((x) => x.files).every((f) => f.why === null)).toBe(true);
    expect(s[2]?.steps).toEqual([
      { command: 'npm run dev', note: null },
      { command: 'npm test', note: null },
    ]);
  });

  it('reading path equals top ranked files (AC-11)', () => {
    const f = facts();
    const reading = buildSkeleton(f)[3]?.files.map((x) => x.path);
    expect(reading).toEqual(f.ranked.slice(0, 10).map((r) => r.path));
    expect(buildSkeleton(f)[3]?.files[2]).toMatchObject({ rank: 0.98, percentile: 2 });
  });

  it('critical paths list chain files once, in chain order, with rank and percentile', () => {
    const files = buildSkeleton(facts())[1]?.files;
    expect(files?.map((x) => x.path)).toEqual(['src/f00.ts', 'src/f01.ts', 'src/f02.ts', 'src/f03.ts']);
    expect(files?.[1]).toMatchObject({ percentile: 1, hotness: 0 });
  });
});

describe('groundNarrative', () => {
  it('drops an invented path, folder and command and counts them (AC-15)', () => {
    const f = facts();
    const answer: OnboardingNarrative = {
      ...emptyAnswer,
      critical_paths: [
        { path: 'src/f00.ts', why: 'entry' },
        { path: 'src/invented.ts', why: 'nope' },
      ],
      guided_reading: [{ path: 'src/f01.ts', why: 'core' }],
      how_to_run: [
        { command: 'npm test', note: 'unit' },
        { command: 'rm -rf /', note: 'bad' },
      ],
      first_tasks: [
        { title: 'Real folder', scope: 'src/lib', complexity: 'Low' },
        { title: 'Invented folder', scope: 'nowhere/dir', complexity: 'Low' },
      ],
    };
    const { sections, dropped } = groundNarrative(answer, buildSkeleton(f), f);
    expect(dropped).toBe(3);
    expect(sections[1]?.files.map((x) => [x.path, x.why])).toEqual([
      ['src/f00.ts', 'entry'],
      ['src/f01.ts', null],
      ['src/f02.ts', null],
      ['src/f03.ts', null],
    ]);
    expect(sections[3]?.files[1]?.why).toBe('core');
    expect(sections[2]?.steps).toEqual([
      { command: 'npm run dev', note: null },
      { command: 'npm test', note: 'unit' },
    ]);
    expect(sections[4]?.tasks.map((t) => t.title)).toEqual(['Real folder']);
    expect(JSON.stringify(sections)).not.toContain('invented');
    expect(JSON.stringify(sections)).not.toContain('rm -rf');
  });

  it('keeps the skeleton order when the answer is reversed (AC-16)', () => {
    const f = facts();
    const skeleton = buildSkeleton(f);
    const reading = skeleton[3]?.files.map((x) => x.path) ?? [];
    const answer: OnboardingNarrative = {
      ...emptyAnswer,
      guided_reading: [...reading].reverse().map((path) => ({ path, why: 'r' })),
    };
    const { sections, dropped } = groundNarrative(answer, skeleton, f);
    expect(sections[3]?.files.map((x) => x.path)).toEqual(reading);
    expect(sections[3]?.files.every((x) => x.why === 'r')).toBe(true);
    expect(dropped).toBe(0);
  });

  it('four tasks → the first 3 valid; an invalid one in front is skipped (EC-12)', () => {
    const f = facts();
    const answer: OnboardingNarrative = {
      ...emptyAnswer,
      first_tasks: [
        { title: 'bad', scope: '../etc', complexity: 'High' },
        { title: 'a', scope: 'src/f00.ts', complexity: 'Low' },
        { title: 'b', scope: 'src', complexity: 'Medium' },
        { title: 'c', scope: 'src/lib/', complexity: 'High' },
        { title: 'd', scope: 'src/f03.ts', complexity: 'Low' },
      ],
    };
    const { sections, dropped } = groundNarrative(answer, buildSkeleton(f), f);
    expect(sections[4]?.tasks.map((t) => t.title)).toEqual(['a', 'b', 'c']);
    expect(sections[4]?.tasks[2]?.scope).toBe('src/lib');
    expect(dropped).toBe(2);
  });

  it('caps the text and keeps the diagram as is (D-plan-5, AC-17)', () => {
    const f = facts();
    const answer: OnboardingNarrative = {
      ...emptyAnswer,
      architecture: { body: 'x'.repeat(5000), diagram: 'not mermaid at all' },
      guided_reading: [{ path: 'src/f00.ts', why: 'y'.repeat(400) }],
      first_tasks: [{ title: 't'.repeat(300), scope: 'src', complexity: 'Low' }],
    };
    const { sections } = groundNarrative(answer, buildSkeleton(f), f);
    expect(sections[0]?.body).toHaveLength(4000);
    expect(sections[0]?.diagram).toBe('not mermaid at all');
    expect(sections[3]?.files[0]?.why).toHaveLength(300);
    expect(sections[4]?.tasks[0]?.title).toHaveLength(200);
  });
});

describe('fitToBudget', () => {
  const big = (): OnboardingFacts => {
    const f = facts();
    return {
      ...f,
      repo: {
        ...f.repo,
        routes: Array.from({ length: 500 }, (_, i) => ({ route: `GET /r/${i}/item`, file: `src/r${i}.ts` })),
      },
    };
  };

  it('500 routes → under the budget by trimming routes only (AC-18)', () => {
    const f = big();
    const { facts: out, tokens } = fitToBudget(f, count, 600);
    expect(tokens).toBeLessThanOrEqual(600);
    expect(out.repo.routes.length).toBeLessThan(500);
    expect(out.repo.dependencies).toEqual(f.repo.dependencies);
    expect(out.repo.folders).toEqual(f.repo.folders);
    expect(out.repo.commands).toEqual(f.repo.commands);
  });

  it('trims in the order routes, dependencies, folders, commands, then reading and chains (≥ 5)', () => {
    const f = big();
    const tiny = fitToBudget(f, count, 1);
    expect(tiny.facts.repo.routes).toEqual([]);
    expect(tiny.facts.repo.dependencies).toEqual([]);
    expect(tiny.facts.repo.folders).toEqual([]);
    expect(tiny.facts.repo.commands).toEqual([]);
    expect(tiny.facts.ranked).toHaveLength(5);
    expect(tiny.facts.chains.length).toBe(2);

    // Without routes the rest is ~170 tokens: a budget just above it empties routes and keeps the rest.
    const noRoutes = fitToBudget({ ...f, repo: { ...f.repo, routes: [] } }, count, 1).tokens;
    const mid = fitToBudget(f, count, noRoutes + 1000);
    expect(mid.facts.repo.routes.length).toBeGreaterThan(0);
    expect(mid.facts.repo.routes.length).toBeLessThan(500);
    expect(mid.facts.repo.dependencies).toEqual(f.repo.dependencies);
    expect(mid.facts.repo.commands).toEqual(f.repo.commands);
  });

  it('leaves facts that already fit untouched', () => {
    const f = facts();
    const out = fitToBudget(f, count, 5000);
    expect(out.facts).toEqual(f);
  });
});

describe('classifyLlmError (REC5)', () => {
  it('maps a config error to llm_unavailable', () => {
    expect(classifyLlmError({ name: 'ConfigError', code: 'config_error', message: 'no key' })).toBe('llm_unavailable');
  });
  it('maps TimeoutError, AbortError and an aborted signal to llm_timeout', () => {
    expect(classifyLlmError(Object.assign(new Error('t'), { name: 'TimeoutError' }))).toBe('llm_timeout');
    expect(classifyLlmError(Object.assign(new Error('a'), { name: 'AbortError' }))).toBe('llm_timeout');
    expect(classifyLlmError(new Error('boom'), AbortSignal.abort())).toBe('llm_timeout');
  });
  it('maps a schema failure to llm_invalid_output', () => {
    expect(classifyLlmError(new Error('OpenRouter structured output failed schema validation for X'))).toBe(
      'llm_invalid_output',
    );
    expect(classifyLlmError(Object.assign(new Error('z'), { name: 'ZodError' }))).toBe('llm_invalid_output');
  });
  it('maps a StructuredOutputError to llm_invalid_output', () => {
    const err = new StructuredOutputError('x', { tokensIn: 1, tokensOut: 2, costUsd: null, attempts: 1 });
    expect(classifyLlmError(err)).toBe('llm_invalid_output');
    expect(classifyLlmError({ code: 'structured_output_invalid' })).toBe('llm_invalid_output');
  });
  it('maps anything else to llm_failed', () => {
    expect(classifyLlmError(new Error('502 bad gateway'), new AbortController().signal)).toBe('llm_failed');
    expect(classifyLlmError('weird')).toBe('llm_failed');
    expect(classifyLlmError(undefined)).toBe('llm_failed');
  });
});

describe('toTour, toView, toLogRecord', () => {
  const result = (over: Partial<GenerationOutcome> = {}): GenerationOutcome => ({
    outcome: 'narrative',
    reason: null,
    sections: buildSkeleton(facts()),
    itemsDropped: 2,
    llmCalls: 1,
    model: 'openrouter/x/y',
    tokensIn: 1000,
    tokensOut: 500,
    costUsd: 0.01,
    inputTokensEstimate: 900,
    ...over,
  });
  const now = new Date('2026-12-06T10:00:00.000Z');
  const repoId = '11111111-1111-4111-8111-111111111111';

  it('toTour fills the contract fields', () => {
    const tour = toTour(repoId, { ...index, status: 'partial', partialReason: 'soft_budget' }, result(), now);
    expect(tour).toMatchObject({
      repo_id: repoId,
      index_sha: 'abc123',
      generated_at: '2026-12-06T10:00:00.000Z',
      outcome: 'narrative',
      degraded_reason: null,
      index_status: 'partial',
      index_partial_reason: 'soft_budget',
      files_indexed: 40,
      files_total: 48,
      llm_calls: 1,
    });
    expect(tour.sections).toHaveLength(5);
    expect(toTour(repoId, index, result(), now).index_partial_reason).toBeNull();
  });

  it('toView marks a tour stale when the index sha moved', () => {
    const tour = toTour(repoId, index, result(), now);
    const row = { repoId, tour, generatedAt: now };
    expect(toView('ready', row, 'abc123')).toMatchObject({ state: 'ready', stale: false, error: null });
    expect(toView('ready', row, 'zzz').stale).toBe(true);
    expect(toView('none', null, 'zzz')).toEqual({ state: 'none', tour: null, stale: false, error: null });
  });

  it('toLogRecord has the AC-27 fields and no prompt or file text', () => {
    const rec = toLogRecord('acme/app', result(), 1234);
    expect(rec).toEqual({
      repo: 'acme/app',
      model: 'openrouter/x/y',
      llm_calls: 1,
      tokens_in: 1000,
      tokens_out: 500,
      cost_usd: 0.01,
      duration_ms: 1234,
      items_dropped: 2,
      outcome: 'ok',
      tokens_estimate: 900,
    });
    const sk = toLogRecord(
      'acme/app',
      result({ outcome: 'skeleton', reason: 'llm_timeout', model: null, tokensIn: null }),
      5,
    );
    expect(sk.outcome).toBe('skeleton:llm_timeout');
    const text = JSON.stringify(rec) + JSON.stringify(sk);
    expect(text).not.toContain('src/f00.ts');
    expect(text).not.toContain('npm test');
  });
});
