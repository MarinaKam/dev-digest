import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  PrBrief,
  BriefView,
  BriefModelOutput,
  BlastRadius,
  Risks,
  PrHistory,
  SmartDiff,
  SmartDiffRole,
  Conformance,
  OnboardingTour,
  EvalRunSummary,
  EvalRunSkill,
  EvalCaseInput,
  EvalCaseDraft,
  EVAL_DIFF_MAX,
  EVAL_NAME_MAX,
  EVAL_TITLE_MAX,
  EVAL_BODY_MAX,
  EVAL_NOTES_MAX,
  MemoryItem,
  RunTrace,
  PromptAssembly,
  ContextDoc,
  ProjectContextList,
  ContextDocContent,
  SaveContextDocInput,
  SetContextAttachmentsInput,
  AgentContextAttachments,
  RunStats,
  RunSummary,
  PrMeta,
  Settings,
  Repo,
  PrDetail,
  SkillName,
  SkillSource,
  CreateSkill,
  UpdateSkill,
} from '@devdigest/shared';

const SECTION_KINDS = [
  'architecture_overview',
  'critical_paths',
  'how_to_run',
  'guided_reading',
  'first_tasks',
] as const;

/** A valid 5-section tour; `over` replaces top-level fields. */
function tour(over: Record<string, unknown> = {}) {
  return {
    repo_id: '8b0d8f2e-3c1a-4f4e-9a52-0d6f2f3a1b11',
    index_sha: 'abc123',
    generated_at: '2026-12-06T10:00:00.000Z',
    outcome: 'skeleton',
    degraded_reason: null,
    index_status: 'full',
    index_partial_reason: null,
    files_indexed: 10,
    files_total: 12,
    model: null,
    llm_calls: 0,
    tokens_in: null,
    tokens_out: null,
    cost_usd: null,
    sections: SECTION_KINDS.map((kind) => ({
      kind,
      title: kind,
      body: '',
      diagram: null,
      files: [],
      steps: [],
      tasks: [] as { title: string; scope: string; complexity: string }[],
      facts: [],
    })),
    ...over,
  };
}

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            callers: [
              { name: 'publicRouter', file: 'b.ts', line: 23, endpoints: ['GET /x'], crons: [] },
            ],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
        degraded: false,
        reason: null,
        index_status: 'full',
        indexed_sha: 'abc',
        history: [],
        limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('BlastRadius requires degraded and accepts read_error with degraded status', () => {
    const base = {
      changed_symbols: [],
      downstream: [],
      summary: 's',
      reason: null,
      index_status: 'full',
      indexed_sha: null,
      history: [],
      limits: { max_callers_per_symbol: 20, bfs_depth: 2 },
    };
    expect(BlastRadius.safeParse(base).success).toBe(false);
    expect(
      BlastRadius.safeParse({
        ...base,
        degraded: true,
        reason: 'read_error',
        index_status: 'degraded',
      }).success,
    ).toBe(true);
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
    expect(SmartDiffRole.options).toEqual(['core', 'tests', 'wiring', 'docs', 'boilerplate']);
  });

  it('Conformance / Onboarding / EvalRunSummary / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() => OnboardingTour.parse(tour())).not.toThrow();
    expect(() => OnboardingTour.parse(tour({ sections: tour().sections.slice(0, 4) }))).toThrow();
    const fourTasks = tour();
    fourTasks.sections[4] = {
      ...fourTasks.sections[4],
      tasks: Array.from({ length: 4 }, (_, i) => ({
        title: `t${i}`,
        scope: 'src',
        complexity: 'Low',
      })),
    };
    expect(() => OnboardingTour.parse(fourTasks)).toThrow();
    expect(() => OnboardingTour.parse(tour({ degraded_reason: 'bogus' }))).toThrow();
    const summary = {
      id: 'r1',
      agent_id: 'a1',
      agent_name: 'Security Reviewer',
      agent_version: 7,
      provider: 'openrouter',
      model: 'm',
      dataset_version: 3,
      trials: 1,
      status: 'done',
      error: null,
      started_at: '2026-12-12T10:00:00.000Z',
      duration_ms: 12000,
      trials_finished: 1,
      trials_total: 1,
      recall: 0.82,
      precision: 0.91,
      grounding_pass_rate: 0.95,
      findings_kept: 4,
      invalid_citations: 0,
      cases_passed: 17,
      cases_total: 20,
      tokens_in: 100,
      tokens_out: 50,
      cost_usd: 0.23,
      cost_complete: true,
    };
    expect(() => EvalRunSummary.parse(summary)).not.toThrow();
    expect(() =>
      EvalRunSummary.parse({
        ...summary,
        recall: null,
        precision: null,
        grounding_pass_rate: null,
        cost_usd: null,
        duration_ms: null,
      }),
    ).not.toThrow();
    expect(() => EvalRunSummary.parse({ ...summary, recall: 1.2 })).toThrow();
    expect(() => EvalRunSummary.parse({ ...summary, agent_version: 'v7' })).toThrow();
    const skill = { name: 's', version: 2, description: 'd', body: 'b' };
    expect(() => EvalRunSkill.parse(skill)).not.toThrow();
    expect(() => EvalRunSkill.parse({ ...skill, version: '2' })).toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
    // Old traces carry neither new field.
    expect(trace.specs_missing).toBeUndefined();
    expect(trace.prompt_assembly.specs_tokens).toBeUndefined();
  });

  it('RunTrace accepts specs_tokens and specs_missing', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' },
      prompt_assembly: { system: 's', user: 'u', specs: '## Project context', specs_tokens: 120 },
      tool_calls: [],
      raw_output: '{}',
      memory_pulled: [],
      specs_read: ['specs/a.md'],
      specs_missing: ['specs/gone.md'],
      log: [],
    });
    expect(trace.prompt_assembly.specs_tokens).toBe(120);
    expect(trace.specs_missing).toEqual(['specs/gone.md']);
    expect(PromptAssembly.safeParse({ system: 's', user: 'u', specs_tokens: null }).success).toBe(true);
    expect(PromptAssembly.safeParse({ system: 's', user: 'u', specs_tokens: 1.5 }).success).toBe(false);
  });
});

describe('project context contracts', () => {
  const doc = { path: 'specs/a.md', kind: 'specs', size_bytes: 10, tokens: 3, used_by_agents: 0 };

  it('parses a document, a list and a document with content', () => {
    expect(ContextDoc.parse(doc)).toEqual(doc);
    const list = { state: 'ok', globs: ['**/specs/**/*.md'], docs: [doc], limited: false, total_tokens: 3 };
    expect(ProjectContextList.parse(list)).toEqual(list);
    expect(ProjectContextList.safeParse({ ...list, state: 'broken' }).success).toBe(false);
    expect(ContextDocContent.parse({ ...doc, content: '# a' }).content).toBe('# a');
  });

  it('rejects a bad kind and a negative count', () => {
    expect(ContextDoc.safeParse({ ...doc, kind: 'notes' }).success).toBe(false);
    expect(ContextDoc.safeParse({ ...doc, tokens: -1 }).success).toBe(false);
  });

  it('checks only the shape of the save and attachment inputs', () => {
    expect(SaveContextDocInput.safeParse({ path: '../x', content: '' }).success).toBe(true);
    expect(SaveContextDocInput.safeParse({ path: 'a.md' }).success).toBe(false);
    expect(SetContextAttachmentsInput.safeParse({ paths: ['a', 'a'] }).success).toBe(true);
    expect(SetContextAttachmentsInput.safeParse({ paths: 'a' }).success).toBe(false);
  });

  it('AgentContextAttachments carries the inherited paths', () => {
    const value = { paths: ['specs/a.md'], inherited: [{ path: 'docs/b.md', skill: 'edge-case' }] };
    expect(AgentContextAttachments.parse(value)).toEqual(value);
    expect(AgentContextAttachments.safeParse({ paths: [] }).success).toBe(false);
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
        clone_status: 'failed',
        access_problem: { code: 'no_access', source: 'clone', at: '2026-11-28T10:00:00.000Z' },
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });
});

describe('run cost contracts', () => {
  const stats = { duration_ms: 8200, tokens_in: 8200, tokens_out: 1300, findings: 2, grounding: '2/2 passed' };
  const summary = {
    run_id: 'r1',
    agent_id: 'a1',
    agent_name: 'Security Reviewer',
    provider: 'openrouter',
    model: 'deepseek/deepseek-v4-flash',
    status: 'done',
    error: null,
    duration_ms: 8200,
    tokens_in: 8200,
    tokens_out: 1300,
    findings_count: 2,
    grounding: '2/2 passed',
    ran_at: '2026-06-11T18:44:34.000Z',
    score: 61,
    blockers: 0,
  };
  const pr = {
    number: 482,
    title: 't',
    author: 'a',
    branch: 'b',
    base: 'main',
    head_sha: 'sha',
    additions: 1,
    deletions: 0,
    files_count: 1,
    status: 'needs_review',
  };

  it('RunStats keeps a cost, keeps a real zero, and keeps null apart from zero', () => {
    expect(RunStats.parse({ ...stats, cost_usd: 0.014 }).cost_usd).toBe(0.014);
    expect(RunStats.parse({ ...stats, cost_usd: 0 }).cost_usd).toBe(0);
    expect(RunStats.parse({ ...stats, cost_usd: null }).cost_usd).toBeNull();
  });

  it('RunStats still parses a trace stored before the cost field existed', () => {
    expect(RunStats.parse(stats).cost_usd ?? null).toBeNull();
  });

  it('RunSummary requires cost_usd and distinguishes null from zero', () => {
    expect(RunSummary.parse({ ...summary, cost_usd: 0.014 }).cost_usd).toBe(0.014);
    expect(RunSummary.parse({ ...summary, cost_usd: 0 }).cost_usd).toBe(0);
    expect(RunSummary.parse({ ...summary, cost_usd: null }).cost_usd).toBeNull();
    expect(() => RunSummary.parse(summary)).toThrow();
  });

  it('PrMeta carries in-flight runs and per-severity findings on the list endpoint', () => {
    const counts = { CRITICAL: 1, WARNING: 2, SUGGESTION: 0 };
    const parsed = PrMeta.parse({ ...pr, active_runs: 2, findings_by_severity: counts });
    expect(parsed.active_runs).toBe(2);
    expect(parsed.findings_by_severity).toEqual(counts);
    expect(PrMeta.parse({ ...pr, findings_by_severity: null }).findings_by_severity).toBeNull();
    // Both are optional: a PR from the detail endpoint has neither.
    expect(PrMeta.parse(pr).active_runs ?? 0).toBe(0);
    expect(() => PrMeta.parse({ ...pr, findings_by_severity: { CRITICAL: 1 } })).toThrow();
  });

  it('PrMeta carries the PR cost on the list endpoint', () => {
    expect(PrMeta.parse({ ...pr, cost_usd: 0.022 }).cost_usd).toBe(0.022);
    expect(PrMeta.parse({ ...pr, cost_usd: 0 }).cost_usd).toBe(0);
    expect(PrMeta.parse({ ...pr, cost_usd: null }).cost_usd).toBeNull();
    expect(PrMeta.parse(pr).cost_usd ?? null).toBeNull();
  });

  it('a cost must be a number', () => {
    expect(() => RunSummary.parse({ ...summary, cost_usd: '0.014' })).toThrow();
    expect(() => RunStats.parse({ ...stats, cost_usd: '0.014' })).toThrow();
    expect(() => PrMeta.parse({ ...pr, cost_usd: '0.014' })).toThrow();
  });
});

describe('skill contracts', () => {
  const valid = { name: 'edge-case-coverage', description: 'Flag it.', type: 'rubric', body: 'B' };

  it('SkillName accepts a slug and rejects anything else', () => {
    expect(SkillName.safeParse('edge-case-coverage').success).toBe(true);
    for (const bad of ['Edge', 'a--b', '-a', 'a-', 'a'.repeat(65), '']) {
      expect(SkillName.safeParse(bad).success).toBe(false);
    }
    expect(SkillName.safeParse('a'.repeat(64)).success).toBe(true);
  });

  it('CreateSkill caps description at 1024 and body at 20,000 characters', () => {
    expect(CreateSkill.safeParse({ ...valid, description: 'd'.repeat(1024) }).success).toBe(true);
    expect(CreateSkill.safeParse({ ...valid, description: 'd'.repeat(1025) }).success).toBe(false);
    expect(CreateSkill.safeParse({ ...valid, body: 'b'.repeat(20_000) }).success).toBe(true);
    expect(CreateSkill.safeParse({ ...valid, body: 'b'.repeat(20_001) }).success).toBe(false);
    expect(CreateSkill.safeParse({ ...valid, description: '' }).success).toBe(false);
  });

  it('SkillSource has imported_file and keeps extracted', () => {
    expect(SkillSource.parse('imported_file')).toBe('imported_file');
    expect(SkillSource.parse('extracted')).toBe('extracted');
  });

  it('a save may carry a version note of up to 200 characters', () => {
    expect(UpdateSkill.parse({ body: 'b', version_note: 'Tightened' })).toEqual({ body: 'b', version_note: 'Tightened' });
    expect(UpdateSkill.safeParse({ version_note: 'n'.repeat(201) }).success).toBe(false);
    expect(CreateSkill.safeParse({ ...valid, version_note: 'Imported from x.zip' }).success).toBe(true);
  });

  it('UpdateSkill takes any subset and never a source', () => {
    expect(UpdateSkill.parse({ enabled: false })).toEqual({ enabled: false });
    expect(UpdateSkill.safeParse({ source: 'manual' }).success).toBe(false);
  });
});

describe('PrBrief / BriefView parse the spec shapes', () => {
  const brief = {
    summary: 'Adds a brief.',
    risks: [{ kind: 'logic', title: 't', explanation: 'e', severity: 'high', file_refs: ['a.ts'] }],
    review_focus: [{ file: 'a.ts', line: 3, reason: 'core change' }],
    intent: { intent: 'i', in_scope: ['a'], out_of_scope: [] },
    blast_summary: null,
    missing: ['blast', 'linked_issue'],
    head_sha: 'abc123',
    generated_at: '2026-12-06T10:00:00.000Z',
    model: 'm',
    tokens_in: 10,
    tokens_out: 5,
    cost_usd: null,
  };

  it('parses a ready view and a none view', () => {
    const ready = { status: 'ready', brief, stale: false, current_head_sha: 'abc123', last_error: null };
    expect(BriefView.parse(ready)).toEqual(ready);
    const none = {
      status: 'none',
      brief: null,
      stale: false,
      current_head_sha: 'abc123',
      last_error: { code: 'llm_failed', message: 'boom' },
    };
    expect(BriefView.parse(none)).toEqual(none);
  });

  it('rejects an unknown missing key, status, error code and a non-positive focus line', () => {
    expect(PrBrief.safeParse({ ...brief, missing: ['history'] }).success).toBe(false);
    expect(
      BriefView.safeParse({ status: 'done', brief: null, stale: false, current_head_sha: 'x', last_error: null }).success,
    ).toBe(false);
    expect(
      BriefView.safeParse({
        status: 'none',
        brief: null,
        stale: false,
        current_head_sha: 'x',
        last_error: { code: 'nope', message: 'm' },
      }).success,
    ).toBe(false);
    expect(PrBrief.safeParse({ ...brief, review_focus: [{ file: 'a', line: 0, reason: 'r' }] }).success).toBe(false);
  });

  it('BriefModelOutput has no count or length limits', () => {
    const many = Array.from({ length: 50 }, (_, i) => ({ file: `f${i}.ts`, line: i + 1, reason: 'r'.repeat(2000) }));
    expect(BriefModelOutput.safeParse({ summary: 's'.repeat(10000), risks: [], review_focus: many }).success).toBe(true);
  });
});

describe('EvalCaseInput limits (NFR-4)', () => {
  const input = {
    name: 'case',
    input_diff: 'd',
    input_meta: { title: 't', body: 'b' },
    expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 2 },
    notes: 'n',
  };
  const withField = (patch: Record<string, unknown>) => ({ ...input, ...patch });
  const withMeta = (patch: Record<string, unknown>) =>
    withField({ input_meta: { ...input.input_meta, ...patch } });

  it.each([
    ['name', EVAL_NAME_MAX, (v: string) => withField({ name: v })],
    ['input_diff', EVAL_DIFF_MAX, (v: string) => withField({ input_diff: v })],
    ['notes', EVAL_NOTES_MAX, (v: string) => withField({ notes: v })],
    ['title', EVAL_TITLE_MAX, (v: string) => withMeta({ title: v })],
    ['body', EVAL_BODY_MAX, (v: string) => withMeta({ body: v })],
  ])('%s: max accepted, max+1 refused', (_f, max, build) => {
    expect(EvalCaseInput.safeParse(build('x'.repeat(max))).success).toBe(true);
    expect(EvalCaseInput.safeParse(build('x'.repeat(max + 1))).success).toBe(false);
  });

  it('refuses an empty or blank name', () => {
    expect(EvalCaseInput.safeParse(withField({ name: '   ' })).success).toBe(false);
  });

  it('a draft accepts a diff over the limit', () => {
    const draft = {
      agent_id: 'a',
      agent_name: 'A',
      case: withField({ input_diff: 'x'.repeat(EVAL_DIFF_MAX + 1) }),
    };
    expect(EvalCaseDraft.safeParse(draft).success).toBe(true);
  });
});

describe('EvalCaseInput request-only limits', () => {
  const input = {
    name: 'case',
    input_diff: 'd',
    input_meta: { title: 't', body: 'b' },
    expectation: { type: 'must_find', file: 'a.ts', start_line: 1, end_line: 2 },
  };
  it('head_sha: 64 accepted, 65 refused', () => {
    const meta = (v: string) => ({ ...input, input_meta: { ...input.input_meta, head_sha: v } });
    expect(EvalCaseInput.safeParse(meta('a'.repeat(64))).success).toBe(true);
    expect(EvalCaseInput.safeParse(meta('a'.repeat(65))).success).toBe(false);
  });
  it('expectation.title: EVAL_TITLE_MAX accepted, one more refused', () => {
    const exp = (v: string) => ({ ...input, expectation: { ...input.expectation, title: v } });
    expect(EvalCaseInput.safeParse(exp('x'.repeat(EVAL_TITLE_MAX))).success).toBe(true);
    expect(EvalCaseInput.safeParse(exp('x'.repeat(EVAL_TITLE_MAX + 1))).success).toBe(false);
  });
  it('a draft response stays unlimited', () => {
    const draft = {
      agent_id: 'a',
      agent_name: 'A',
      case: {
        ...input,
        input_meta: { ...input.input_meta, head_sha: 'h'.repeat(200) },
        expectation: { ...input.expectation, title: 'x'.repeat(EVAL_TITLE_MAX + 1) },
      },
    };
    expect(EvalCaseDraft.safeParse(draft).success).toBe(true);
  });
});
