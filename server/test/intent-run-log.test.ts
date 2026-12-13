/**
 * The intent step of a review run in the Live Log: the pure formatters and
 * `IntentService.ensureForRun` for a stored intent, a fresh classification and
 * a failure. The Live Log shows the message text only, so each fact is checked
 * in the text; the leak tests also cover the structured `data` that reaches
 * the SSE event and stdout.
 */
import type { Container } from '../src/platform/container.js';
import { describe, expect, it } from 'vitest';
import type { IntentContext, UnifiedDiff } from '@devdigest/shared';
import { MockLLMProvider } from '../src/adapters/mocks.js';
import {
  INTENT_LOG_MAX_SOURCES,
  INTENT_LOG_MAX_TEXT,
  formatIntentCached,
  formatIntentFailed,
  formatIntentReady,
  formatIntentSources,
  formatIntentTokens,
  oneLine,
  safeRef,
  safeSourcesForLog,
} from '../src/modules/intent/run-log.js';
import { IntentService } from '../src/modules/intent/service.js';

const TOKEN = 'ghp_0123456789abcdefghijklmnopqrstuvwxyz';
const DIFF_MARKER = 'SECRET_DIFF_LINE';
const BODY_MARKER = 'PR_BODY_MARKER';
const SOURCE_MARKER = 'SOURCE_TEXT_MARKER';

// Built from code points so no raw line separator sits in this source file.
const LINE_SEP = String.fromCodePoint(0x2028);
const PARA_SEP = String.fromCodePoint(0x2029);

describe('run-log formatters', () => {
  it('oneLine flattens newlines, controls and U+2028/U+2029 and caps the length', () => {
    // Catches: a reference from the PR body that forges a second Live Log line.
    expect(oneLine(`a\r\nb${LINE_SEP}c${PARA_SEP}d\te\u0000f`)).toBe('a b c d e f');
    expect(oneLine('x'.repeat(INTENT_LOG_MAX_TEXT + 50))).toBe(`${'x'.repeat(INTENT_LOG_MAX_TEXT)}…`);
    expect(oneLine('short', 10)).toBe('short');
  });

  it('safeRef strips userinfo, query and fragment from an external URL only', () => {
    // Catches: a token in a PR-body link query string reaching the log.
    expect(safeRef({ kind: 'external_url', ref: `https://user:pw@host.example/p?token=${TOKEN}#x` })).toBe(
      'https://host.example/p',
    );
    expect(safeRef({ kind: 'external_url', ref: `not a url?token=${TOKEN}#f` })).toBe('not a url');
    // An invalid port makes `new URL` throw; the fallback must still drop userinfo.
    expect(safeRef({ kind: 'external_url', ref: 'https://u:pw@host.example:99999/x' })).not.toContain('pw');
    expect(safeRef({ kind: 'repo_file', ref: 'docs/a.md\nforged line' })).toBe('docs/a.md forged line');
    expect(safeRef({ kind: 'github_issue', ref: 'acme/api#12' })).toBe('acme/api#12');
  });

  it('formatIntentSources lists kind, ref, status and the reason of an unavailable source', () => {
    expect(
      formatIntentSources([
        { kind: 'github_issue', ref: 'acme/api#12', status: 'used', reason: null },
        { kind: 'repo_file', ref: 'docs/a.md', status: 'used', reason: null },
        {
          kind: 'external_url',
          ref: 'https://example.com/spec',
          status: 'unavailable',
          reason: 'external URLs are never fetched',
        },
      ]),
    ).toBe(
      'Intent sources — 2/3 used: github_issue acme/api#12 used; repo_file docs/a.md used; external_url https://example.com/spec unavailable (external URLs are never fetched)',
    );
    expect(formatIntentSources([])).toBe('Intent sources — none linked in the PR description');
  });

  it('formatIntentSources shows at most the cap and counts the rest as "+N more"', () => {
    // Catches: a PR with hundreds of links flooding the Live Log.
    const sources = Array.from({ length: INTENT_LOG_MAX_SOURCES + 3 }, (_, i) => ({
      kind: 'repo_file' as const,
      ref: `docs/f${i}.md`,
      status: 'used' as const,
      reason: null,
    }));
    const line = formatIntentSources(sources);
    expect(line).toContain(`docs/f${INTENT_LOG_MAX_SOURCES - 1}.md used`);
    expect(line).not.toContain(`docs/f${INTENT_LOG_MAX_SOURCES}.md`);
    expect(line.endsWith('; +3 more')).toBe(true);
    expect(line).toContain(`${INTENT_LOG_MAX_SOURCES + 3}/${INTENT_LOG_MAX_SOURCES + 3} used`);
  });

  it('formats the cached, ready, tokens and failed lines', () => {
    const counts = { confidence: 'high' as const, inScope: 3, outOfScope: 1 };
    expect(formatIntentCached(counts)).toBe(
      'Intent loaded from cache — no model call (the stored intent does not record its model); confidence high, 3 in scope, 1 out of scope',
    );
    const choice = { provider: 'openai', model: 'gpt-4.1-mini' };
    expect(formatIntentReady({ ...counts, choice, reportedModel: 'gpt-4.1-mini' })).toBe(
      'Intent ready — model openai/gpt-4.1-mini; confidence high, 3 in scope, 1 out of scope',
    );
    expect(formatIntentReady({ ...counts, choice, reportedModel: 'gpt-4.1-mini-2025-04-14' })).toBe(
      'Intent ready — model openai/gpt-4.1-mini (provider reported gpt-4.1-mini-2025-04-14); confidence high, 3 in scope, 1 out of scope',
    );
    expect(
      formatIntentTokens({
        inputTokens: 1180,
        fullDiffTokens: 18400,
        savedTokens: 17220,
        savedPct: 94,
        tokensIn: 1201,
        tokensOut: 210,
      }),
    ).toBe(
      'Intent tokens — classifier input ~1180 vs full diff ~18400 (saved 17220, 94%); provider reported 1201 in / 210 out',
    );
    expect(formatIntentTokens(undefined)).toBe(
      'Intent tokens — not measured for this run (it joined a classification already in progress)',
    );
    expect(formatIntentFailed({ choice, reason: 'timeout\nafter 60s' })).toBe(
      'Intent unavailable — model openai/gpt-4.1-mini; reason: timeout after 60s',
    );
    expect(formatIntentFailed({ choice: undefined, reason: 'no key' })).toBe(
      'Intent unavailable — model not resolved; reason: no key',
    );
  });

  it('safeSourcesForLog applies the same safety as the message text', () => {
    const out = safeSourcesForLog([
      { kind: 'external_url', ref: `https://u:p@h.example/x?t=${TOKEN}`, status: 'unavailable', reason: 'a\nb' },
      { kind: 'repo_file', ref: 'docs/a.md', status: 'used', reason: null },
    ]);
    expect(out).toEqual([
      { kind: 'external_url', ref: 'https://h.example/x', status: 'unavailable', reason: 'a b' },
      { kind: 'repo_file', ref: 'docs/a.md', status: 'used', reason: null },
    ]);
  });
});

// ---------- ensureForRun ----------

interface Logged {
  msg: string;
  data: unknown;
}

const intentFixture = { intent: 'Add a thing', in_scope: ['a', 'b'], out_of_scope: ['c'] };
const diff: UnifiedDiff = {
  raw: `diff --git a/x.ts b/x.ts\n@@ -1,1 +1,2 @@\n+${DIFF_MARKER}\n${'+filler line of the diff\n'.repeat(400)}`,
  files: [
    {
      path: 'x.ts',
      additions: 401,
      deletions: 0,
      hunks: [
        { oldStart: 1, oldLines: 1, newStart: 1, newLines: 2 } as UnifiedDiff['files'][number]['hunks'][number],
      ],
    },
  ],
};
const pull = {
  id: 'pr-1',
  number: 7,
  title: 'Add a thing',
  body: `${BODY_MARKER} see docs/spec.md and https://user:pw@host.example/spec?token=${TOKEN}#frag`,
  base: 'main',
  headSha: 'abc',
};
const repo = { owner: 'acme', name: 'api' };

interface Setup {
  service: IntentService;
  logs: Logged[];
  runLog: { info(msg: string, data?: unknown): void };
  llm: MockLLMProvider;
  upserts: () => number;
}

function setup(opts: {
  stored?: { intent: typeof intentFixture; context: IntentContext };
  llm?: MockLLMProvider;
  override?: () => Promise<{ provider: string; model: string } | undefined>;
}): Setup {
  const llm = opts.llm ?? new MockLLMProvider('openai', { structured: intentFixture });
  const state = { upserts: 0 };
  const container = {
    reviewRepo: {
      getPull: async () => pull,
      getRepo: async () => repo,
      getIntent: async () => opts.stored ?? null,
      upsertIntent: async () => {
        state.upserts += 1;
      },
    },
    featureModelOverride: opts.override ?? (async () => undefined),
    tokenizer: { count: (text: string) => Math.ceil(text.length / 4) },
    llm: async () => llm,
    git: { readFile: async () => `${SOURCE_MARKER} body of the spec`, diff: async () => diff },
  } as unknown as Container;
  const logs: Logged[] = [];
  const runLog = { info: (msg: string, data?: unknown) => void logs.push({ msg, data }) };
  return { service: new IntentService(container), logs, runLog, llm, upserts: () => state.upserts };
}

function expectNoLeak(logs: Logged[]): void {
  // Catches: diff, PR body, source text or a token-shaped secret in the log.
  const everything = logs.map((l) => `${l.msg}\n${JSON.stringify(l.data) ?? ''}`).join('\n');
  expect(everything).not.toContain(DIFF_MARKER);
  expect(everything).not.toContain(BODY_MARKER);
  expect(everything).not.toContain(SOURCE_MARKER);
  expect(everything).not.toContain('ghp_');
  expect(everything).not.toContain('user:pw');
  expect(everything).not.toContain('pw@');
  for (const l of logs) expect(l.msg).not.toMatch(/[\r\n\p{Zl}\p{Zp}]/u);
}

describe('IntentService.ensureForRun run log', () => {
  it('stored intent: says no model was called, lists sources safely, makes no LLM call', async () => {
    // Catches: claiming a model for a cached intent, or logging raw stored refs.
    const s = setup({
      stored: {
        intent: intentFixture,
        context: {
          confidence: 'low',
          sources: [
            {
              kind: 'external_url',
              ref: `https://user:pw@host.example/spec?token=${TOKEN}#frag`,
              status: 'unavailable',
              reason: 'external URLs\nare not fetched',
              bytes: null,
            },
          ],
        },
      },
    });
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toEqual(intentFixture);
    const msgs = s.logs.map((l) => l.msg);
    expect(msgs[0]).toBe(
      'Intent loaded from cache — no model call (the stored intent does not record its model); confidence low, 2 in scope, 1 out of scope',
    );
    expect(msgs[1]).toBe(
      'Intent sources — 0/1 used: external_url https://host.example/spec unavailable (external URLs are not fetched)',
    );
    expect(msgs).toHaveLength(2);
    expect(s.llm.calls).toHaveLength(0);
    expectNoLeak(s.logs);
  });

  it('fresh classification: names the model, the token saving and the sources; no bare "classified" line', async () => {
    // Catches: the old "intent: classified" Live Log line returning, or the
    // model, tokens or sources missing from the message text.
    const s = setup({});
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toEqual(intentFixture);
    const msgs = s.logs.map((l) => l.msg);
    expect(msgs).not.toContain('intent: classified');
    expect(msgs).not.toContain('');

    expect(msgs[0]).toBe(
      'Intent ready — model openrouter/deepseek/deepseek-v4-flash; confidence low, 2 in scope, 1 out of scope',
    );
    expect(msgs[1]).toMatch(
      /^Intent tokens — classifier input ~\d+ vs full diff ~\d+ \(saved \d+, \d+%\); provider reported 100 in \/ 50 out$/,
    );
    expect(msgs[2]).toMatch(
      /^Intent sources — 1\/2 used: repo_file docs\/spec\.md used; external_url https:\/\/host\.example\/spec unavailable \(.+\)$/,
    );
    expect(msgs).toHaveLength(3);

    // The structured record rides on the tokens line, with safe sources.
    const record = s.logs[1]?.data as Record<string, unknown>;
    expect(record).toMatchObject({ prId: 'pr-1', correlationId: 'run-1', tokensIn: 100, tokensOut: 50 });
    expect(JSON.stringify(record.sources)).toContain('https://host.example/spec"');
    expect(s.upserts()).toBe(1);
    expectNoLeak(s.logs);
  });

  it('fresh classification: turns reasoning off and logs the reasoning tokens in the record', async () => {
    // Catches: the classifier paying for hidden reasoning, or its spend going unmeasured.
    const llm = new MockLLMProvider('openai', { structured: intentFixture, reasoningTokens: 40 });
    const s = setup({ llm });
    await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    const req = llm.calls[0]?.req as { reasoning?: unknown } | undefined;
    expect(req?.reasoning).toEqual({ effort: 'none' });
    expect(s.logs[1]?.data).toMatchObject({ reasoningTokens: 40 });
  });

  it('fresh classification: the record holds null reasoning tokens when the provider reports none', async () => {
    const s = setup({});
    await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    const record = s.logs[1]?.data as Record<string, unknown> | undefined;
    expect(record?.reasoningTokens).toBeNull();
  });

  it('fresh classification: shows the provider-reported model when it differs from the choice', async () => {
    // Catches: hiding a provider that answered with another model than asked.
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    const original = llm.completeStructured.bind(llm);
    llm.completeStructured = async (req) => ({ ...(await original(req)), model: 'gpt-4.1-mini-2025-04-14' });
    const s = setup({ llm, override: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }) });
    await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(s.logs[0]?.msg).toContain(
      'model openai/gpt-4.1-mini (provider reported gpt-4.1-mini-2025-04-14)',
    );
  });

  it('a run that joins an in-flight classification says the tokens were not measured', async () => {
    // Catches: inventing token figures for a run that never saw the record.
    const s = setup({});
    await Promise.all([
      s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-a'),
      s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-b'),
    ]);
    const msgs = s.logs.map((l) => l.msg);
    expect(msgs.filter((m) => m.includes('classifier input ~'))).toHaveLength(1);
    expect(msgs).toContain(
      'Intent tokens — not measured for this run (it joined a classification already in progress)',
    );
    expect(s.llm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    expectNoLeak(s.logs);
  });

  it('failure: names the attempted model and the reason, and resolves undefined', async () => {
    // Catches: a failed intent step that hides which model was tried.
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    llm.completeStructured = async () => {
      throw new Error('rate limited\nretry later');
    };
    const s = setup({ llm, override: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }) });
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toBeUndefined();
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0]?.msg).toBe(
      'Intent unavailable — model openai/gpt-4.1-mini; reason: The intent model call failed (openai/gpt-4.1-mini): rate limited retry later',
    );
    expect(s.upserts()).toBe(0);
    expectNoLeak(s.logs);
  });

  it('failure after a paid schema failure: the log line and its data carry the usage', async () => {
    // Catches: a paid call that failed the schema being logged as free.
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    llm.completeStructured = async () => {
      throw Object.assign(new Error('schema never validated'), {
        code: 'structured_output_invalid',
        tokensIn: 1200,
        tokensOut: 80,
        costUsd: 0.0042,
        attempts: 3,
      });
    };
    const s = setup({ llm, override: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }) });
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toBeUndefined();
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0]?.msg).toBe(
      'Intent unavailable — model openai/gpt-4.1-mini; reason: The intent model call failed (openai/gpt-4.1-mini): schema never validated; billed 1200 in / 80 out, cost $0.0042',
    );
    expect(s.logs[0]?.data).toEqual({ tokensIn: 1200, tokensOut: 80, costUsd: 0.0042 });
    expectNoLeak(s.logs);
  });

  it('failure after a paid schema failure without a price says the cost is unknown', async () => {
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    llm.completeStructured = async () => {
      throw Object.assign(new Error('bad'), {
        code: 'structured_output_invalid',
        tokensIn: 5,
        tokensOut: 1,
        costUsd: null,
      });
    };
    const s = setup({ llm, override: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }) });
    await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(s.logs[0]?.msg).toContain('billed 5 in / 1 out, cost unknown');
    expect(s.logs[0]?.data).toEqual({ tokensIn: 5, tokensOut: 1, costUsd: null });
  });

  it('failure: a provider error that echoes a key or token never reaches the log', async () => {
    // Catches: the provider error reason logged with only oneLine, no redaction.
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    llm.completeStructured = async () => {
      throw new Error(
        'Incorrect API key sk-or-v1-abc123def456abc123def456abc123 for https://x-access-token:ghp_0123456789abcdefghijklmnopqrstuvwxyz@github.com/o/r.git',
      );
    };
    const s = setup({ llm, override: async () => ({ provider: 'openai', model: 'gpt-4.1-mini' }) });
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toBeUndefined();
    expect(s.logs).toHaveLength(1);
    expect(s.logs[0]?.msg).toContain('[REDACTED]');
    const everything = JSON.stringify(s.logs);
    expect(everything).not.toContain('sk-or-v1');
    expect(everything).not.toContain('ghp_');
    expectNoLeak(s.logs);
  });

  it('failure before the model is resolved says "model not resolved"', async () => {
    // Catches: naming a model that was never chosen.
    const s = setup({
      override: async () => {
        throw new Error('settings unavailable');
      },
    });
    const result = await s.service.ensureForRun('ws', pull, repo, diff, s.runLog, 'run-1');
    expect(result).toBeUndefined();
    expect(s.logs.map((l) => l.msg)).toEqual([
      'Intent unavailable — model not resolved; reason: settings unavailable',
    ]);
  });
});

describe('IntentService.get failure log', () => {
  it('logs the usage of a paid schema failure on the server logger', async () => {
    // Catches: the route path (no run log) dropping the usage of a schema failure.
    const llm = new MockLLMProvider('openai', { structured: intentFixture });
    llm.completeStructured = async () => {
      throw Object.assign(new Error('bad'), {
        code: 'structured_output_invalid',
        tokensIn: 9,
        tokensOut: 2,
        costUsd: 0.01,
      });
    };
    const s = setup({ llm });
    const records: { obj: Record<string, unknown>; msg?: string }[] = [];
    const sink = (obj: unknown, msg?: string) => void records.push({ obj: obj as Record<string, unknown>, msg });
    const log = { info: sink, warn: sink, error: sink, debug: sink };
    await expect(s.service.get('ws', pull.id, log, 'req-1')).rejects.toThrow('The intent model call failed');
    const failed = records.find((r) => r.msg === 'intent: failed');
    expect(failed?.obj).toMatchObject({ correlationId: 'req-1', tokensIn: 9, tokensOut: 2, costUsd: 0.01 });
  });
});
