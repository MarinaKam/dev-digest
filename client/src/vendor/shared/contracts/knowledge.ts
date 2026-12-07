import { z } from 'zod';

/**
 * Conformance, OnboardingTour, Eval, Memory, Conventions, Skills,
 * Agents and their DTOs.
 */

// ---- Conformance ----
export const ConformanceStatus = z.enum(['implemented', 'missing', 'out_of_scope']);
export type ConformanceStatus = z.infer<typeof ConformanceStatus>;

export const ConformanceItem = z.object({
  requirement: z.string(),
  status: ConformanceStatus,
  evidence_file: z.string().nullish(),
  notes: z.string().nullish(),
});
export type ConformanceItem = z.infer<typeof ConformanceItem>;

export const Conformance = z.object({
  spec_id: z.string(),
  spec_title: z.string(),
  items: z.array(ConformanceItem),
  completeness_pct: z.number().min(0).max(100),
});
export type Conformance = z.infer<typeof Conformance>;

// ---- Onboarding ----
/** Index status of a repo (`IndexStatus` in platform.ts names another object). */
export const RepoIndexStatus = z.enum(['full', 'partial', 'degraded', 'failed']);
export type RepoIndexStatus = z.infer<typeof RepoIndexStatus>;

export const OnboardingSectionKind = z.enum([
  'architecture_overview',
  'critical_paths',
  'how_to_run',
  'guided_reading',
  'first_tasks',
]);
export type OnboardingSectionKind = z.infer<typeof OnboardingSectionKind>;

/** The fixed order of the five sections of a tour. */
export const ONBOARDING_SECTION_ORDER = OnboardingSectionKind.options;

export const OnboardingDegradedReason = z.enum([
  'index_not_full',
  'no_rank',
  'llm_failed',
  'llm_timeout',
  'llm_invalid_output',
  'llm_unavailable',
]);
export type OnboardingDegradedReason = z.infer<typeof OnboardingDegradedReason>;

export const OnboardingPartialReason = z.enum([
  'soft_budget',
  'graph_failed',
  'parse_errors',
  'no_files',
]);
export type OnboardingPartialReason = z.infer<typeof OnboardingPartialReason>;

export const ONBOARDING_BODY_MAX = 4000;
export const ONBOARDING_REASON_MAX = 300;
export const ONBOARDING_TASK_TITLE_MAX = 200;
export const ONBOARDING_FIRST_TASKS_MAX = 3;

export const OnboardingTourFile = z.object({
  path: z.string(),
  /** Null in a skeleton (no model call). */
  why: z.string().nullable(),
  rank: z.number(),
  percentile: z.number(),
  hotness: z.number(),
});
export type OnboardingTourFile = z.infer<typeof OnboardingTourFile>;

export const OnboardingRunStep = z.object({
  command: z.string(),
  note: z.string().nullable(),
});
export type OnboardingRunStep = z.infer<typeof OnboardingRunStep>;

export const OnboardingFirstTask = z.object({
  title: z.string(),
  scope: z.string(),
  complexity: z.enum(['Low', 'Medium', 'High']),
});
export type OnboardingFirstTask = z.infer<typeof OnboardingFirstTask>;

export const OnboardingFact = z.object({
  label: z.string(),
  value: z.string(),
});
export type OnboardingFact = z.infer<typeof OnboardingFact>;

/** One shape for all five kinds; the fields used depend on `kind`. */
export const OnboardingTourSection = z.object({
  kind: OnboardingSectionKind,
  title: z.string(),
  /** Markdown; may be empty. */
  body: z.string(),
  /** Mermaid; `architecture_overview` only. */
  diagram: z.string().nullable(),
  files: z.array(OnboardingTourFile).default([]),
  steps: z.array(OnboardingRunStep).default([]),
  tasks: z.array(OnboardingFirstTask).max(ONBOARDING_FIRST_TASKS_MAX).default([]),
  facts: z.array(OnboardingFact).default([]),
});
export type OnboardingTourSection = z.infer<typeof OnboardingTourSection>;

export const OnboardingTour = z.object({
  repo_id: z.string().uuid(),
  index_sha: z.string(),
  generated_at: z.string().datetime(),
  outcome: z.enum(['narrative', 'skeleton']),
  degraded_reason: OnboardingDegradedReason.nullable(),
  index_status: RepoIndexStatus,
  index_partial_reason: OnboardingPartialReason.nullable(),
  files_indexed: z.number().int(),
  /** Indexed + skipped + over the cap. */
  files_total: z.number().int(),
  /** `provider/model`. */
  model: z.string().nullable(),
  llm_calls: z.union([z.literal(0), z.literal(1)]),
  tokens_in: z.number().int().nullable(),
  tokens_out: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  sections: z.array(OnboardingTourSection).length(5),
});
export type OnboardingTour = z.infer<typeof OnboardingTour>;

export const OnboardingViewState = z.enum([
  'unavailable',
  'none',
  'generating',
  'ready',
  'failed',
]);
export type OnboardingViewState = z.infer<typeof OnboardingViewState>;

export const OnboardingView = z.object({
  state: OnboardingViewState,
  tour: OnboardingTour.nullable(),
  /** The index moved since the tour was generated. */
  stale: z.boolean(),
  error: z.string().nullable(),
});
export type OnboardingView = z.infer<typeof OnboardingView>;

export const OnboardingGenerateAccepted = z.object({ state: z.literal('generating') });
export type OnboardingGenerateAccepted = z.infer<typeof OnboardingGenerateAccepted>;

/**
 * The model's answer (structured output). No length or count limits: strict
 * JSON-schema mode handles them poorly; a grounding helper caps them later.
 */
export const OnboardingNarrative = z.object({
  architecture: z.object({ body: z.string(), diagram: z.string().nullable() }),
  critical_paths: z.array(z.object({ path: z.string(), why: z.string() })),
  how_to_run: z.array(z.object({ command: z.string(), note: z.string().nullable() })),
  guided_reading: z.array(z.object({ path: z.string(), why: z.string() })),
  first_tasks: z.array(
    z.object({
      title: z.string(),
      scope: z.string(),
      complexity: z.enum(['Low', 'Medium', 'High']),
    }),
  ),
});
export type OnboardingNarrative = z.infer<typeof OnboardingNarrative>;

// ---- Eval ----
export const EvalPerTrace = z.object({
  name: z.string(),
  pass: z.boolean(),
  expected: z.unknown(),
  actual: z.unknown(),
});
export type EvalPerTrace = z.infer<typeof EvalPerTrace>;

export const EvalRun = z.object({
  recall: z.number().min(0).max(1),
  precision: z.number().min(0).max(1),
  citation_accuracy: z.number().min(0).max(1),
  traces_passed: z.number().int(),
  traces_total: z.number().int(),
  duration_ms: z.number().int(),
  cost_usd: z.number().nullable(),
  per_trace: z.array(EvalPerTrace),
});
export type EvalRun = z.infer<typeof EvalRun>;

export const EvalOwnerKind = z.enum(['skill', 'agent']);
export type EvalOwnerKind = z.infer<typeof EvalOwnerKind>;

export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_files: z.unknown(),
  input_meta: z.unknown(),
  expected_output: z.unknown(),
  notes: z.string().nullish(),
});
export type EvalCase = z.infer<typeof EvalCase>;

// ---- Memory ----
export const MemoryScope = z.enum(['repo', 'global', 'team']);
export type MemoryScope = z.infer<typeof MemoryScope>;

export const MemoryKind = z.enum([
  'decision',
  'convention',
  'preference',
  'fact',
  'learning',
]);
export type MemoryKind = z.infer<typeof MemoryKind>;

export const MemorySource = z.object({
  pr: z.number().int().nullish(),
  context: z.string(),
});
export type MemorySource = z.infer<typeof MemorySource>;

export const MemoryItem = z.object({
  content: z.string(),
  scope: MemoryScope,
  kind: MemoryKind,
  confidence: z.number().min(0).max(1),
  sources: z.array(MemorySource),
});
export type MemoryItem = z.infer<typeof MemoryItem>;

// ---- Skills ----
export const SkillType = z.enum(['rubric', 'convention', 'security', 'custom']);
export type SkillType = z.infer<typeof SkillType>;

// Open list: `extracted` is for skills mined from a repository (L02 homework).
export const SkillSource = z.enum([
  'manual',
  'imported_url',
  'imported_file',
  'extracted',
  'community',
]);
export type SkillSource = z.infer<typeof SkillSource>;

/** A skill name is a slug: lowercase letters and digits joined by single dashes. */
export const SkillName = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, digits and single dashes');
export type SkillName = z.infer<typeof SkillName>;

export const SKILL_DESCRIPTION_MAX = 1024;
export const SKILL_BODY_MAX = 20_000;
export const SKILL_VERSION_NOTE_MAX = 200;

/** A short note stored on the version a save creates. */
const VersionNote = z.string().trim().max(SKILL_VERSION_NOTE_MAX).optional();

/** An agent that links a skill, as shown on the skill. */
export const SkillUser = z.object({ id: z.string(), name: z.string() });
export type SkillUser = z.infer<typeof SkillUser>;

export const Skill = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  type: SkillType,
  source: SkillSource,
  body: z.string(),
  enabled: z.boolean(),
  version: z.number().int(),
  evidence_files: z.array(z.string()).nullish(),
  /** Lines of the body that look like a prompt injection; empty when none. */
  injection_flags: z.array(z.string()).default([]),
  used_by: z.array(SkillUser).default([]),
  created_at: z.string().optional(),
});
export type Skill = z.infer<typeof Skill>;

const SkillFields = z.object({
  name: SkillName,
  description: z.string().trim().min(1).max(SKILL_DESCRIPTION_MAX),
  type: SkillType,
  body: z.string().trim().min(1).max(SKILL_BODY_MAX),
  enabled: z.boolean().optional(),
});

export const CreateSkill = SkillFields.extend({
  source: z.enum(['manual', 'imported_file', 'imported_url']).optional(),
  version_note: VersionNote,
}).strict();
export type CreateSkill = z.infer<typeof CreateSkill>;

export const UpdateSkill = SkillFields.partial().extend({ version_note: VersionNote }).strict();
export type UpdateSkill = z.infer<typeof UpdateSkill>;

export const SkillVersion = z.object({
  skill_id: z.string(),
  version: z.number().int(),
  body: z.string(),
  note: z.string().nullable(),
  created_at: z.string(),
});
export type SkillVersion = z.infer<typeof SkillVersion>;

/** Base64 length of the largest upload (1 MiB): 4 characters per 3 bytes. */
export const SKILL_IMPORT_BASE64_MAX = 1_398_104;

export const SkillImportRequest = z.object({
  filename: z.string().min(1).max(255),
  content_base64: z.string().min(1).max(SKILL_IMPORT_BASE64_MAX).base64(),
});
export type SkillImportRequest = z.infer<typeof SkillImportRequest>;

export const SkillImportPreview = z.object({
  draft: z.object({
    name: z.string(),
    description: z.string(),
    type: SkillType,
    body: z.string(),
    source: z.enum(['imported_file', 'imported_url']),
  }),
  core_path: z.string(),
  skipped_files: z.array(
    z.object({ path: z.string(), reason: z.enum(['not_markdown', 'extra_markdown']) }),
  ),
  ignored_keys: z.array(z.string()),
  unreadable_keys: z.array(z.object({ key: z.string(), line: z.number().int(), reason: z.string() })),
  warnings: z.array(z.string()),
  /** Lines of the body that look like a prompt injection; empty when none. */
  injection_flags: z.array(z.string()).default([]),
});
export type SkillImportPreview = z.infer<typeof SkillImportPreview>;

/** Largest markdown file the URL import downloads. */
export const SKILL_IMPORT_URL_MAX_BYTES = 1_048_576;

export const SkillImportUrlRequest = z
  .object({ url: z.string().trim().url().max(2048) })
  .strict();
export type SkillImportUrlRequest = z.infer<typeof SkillImportUrlRequest>;

export const CommunitySkill = z.object({
  name: z.string(),
  repo: z.string(),
  stars: z.number().int(),
  lang: z.string(),
  desc: z.string(),
});
export type CommunitySkill = z.infer<typeof CommunitySkill>;

// ---- Conventions ----
/** `pending` until the user decides; a `rejected` one stays marked and is never re-added by a scan. */
export const ConventionStatus = z.enum(['pending', 'accepted', 'rejected']);
export type ConventionStatus = z.infer<typeof ConventionStatus>;

export const CONVENTION_RULE_MAX = 500;
/** Most conventions one extraction may return. */
export const CONVENTIONS_PER_RUN_MAX = 20;
/** Most conventions one skill may be built from. */
export const CONVENTIONS_PER_SKILL_MAX = 50;

export const ConventionCandidate = z.object({
  id: z.string(),
  repo_id: z.string(),
  rule: z.string(),
  evidence_path: z.string(),
  evidence_snippet: z.string(),
  evidence_line_start: z.number().int().nullish(),
  evidence_line_end: z.number().int().nullish(),
  /** Commit the evidence was read at; the GitHub link pins to it. */
  evidence_sha: z.string().nullish(),
  confidence: z.number().min(0).max(1),
  accepted: z.boolean(),
  status: ConventionStatus,
});
export type ConventionCandidate = z.infer<typeof ConventionCandidate>;


/**
 * How a run picks source files: `top` = the 12 best-ranked files, `spread` =
 * 24 ranked files spread across folders (the default; more parts of the repo).
 */
export const ConventionSampling = z.enum(['top', 'spread']);
export type ConventionSampling = z.infer<typeof ConventionSampling>;

export const ExtractConventionsRequest = z
  .object({ sampling: ConventionSampling.optional() })
  .strict();
export type ExtractConventionsRequest = z.infer<typeof ExtractConventionsRequest>;

/** One extraction run: what it read, what the model proposed, what was kept and added. */
export const ConventionScan = z.object({
  at: z.string(),
  sampling: ConventionSampling,
  files_sampled: z.number().int(),
  /** Rules the model returned. */
  proposed: z.number().int(),
  /** Rules whose evidence was found in the files (the rest were dropped by code). */
  kept: z.number().int(),
  /** Kept rules that were new for this repo (not already accepted, rejected or listed). */
  added: z.number().int(),
  model: z.string(),
  cost_usd: z.number().nullable(),
});
export type ConventionScan = z.infer<typeof ConventionScan>;

/** A run in flight: when it started and, once known, what it reads and with which model. */
export const ConventionRun = z.object({
  started_at: z.string(),
  sampling: ConventionSampling,
  files_sampled: z.number().int().nullable(),
  model: z.string().nullable(),
});
export type ConventionRun = z.infer<typeof ConventionRun>;

/**
 * The candidates of one repo (accepted, pending, then rejected), its last run
 * (`null` = never run) and the run in flight, if any (`null` = none), so every
 * open page sees it.
 */
export const ConventionList = z.object({
  candidates: z.array(ConventionCandidate),
  last_scan: ConventionScan.nullable(),
  running: ConventionRun.nullable(),
});
export type ConventionList = z.infer<typeof ConventionList>;

export const UpdateConvention = z
  .object({
    rule: z.string().trim().min(1).max(CONVENTION_RULE_MAX).optional(),
    status: ConventionStatus.optional(),
  })
  .strict()
  .refine((v) => v.rule !== undefined || v.status !== undefined, {
    message: 'Send a rule or a status',
  });
export type UpdateConvention = z.infer<typeof UpdateConvention>;

/** The model's answer for one extraction run (structured output). */
export const ConventionExtraction = z.object({
  conventions: z
    .array(
      z.object({
        rule: z.string(),
        evidence_path: z.string(),
        line_start: z.number().int(),
        line_end: z.number().int(),
        evidence_snippet: z.string(),
        confidence: z.number(),
      }),
    )
    .max(CONVENTIONS_PER_RUN_MAX),
});
export type ConventionExtraction = z.infer<typeof ConventionExtraction>;

/** Save accepted conventions of one repo as a `convention` skill (`source: extracted`). */
export const CreateSkillFromConventions = z
  .object({
    convention_ids: z.array(z.string().uuid()).min(1).max(CONVENTIONS_PER_SKILL_MAX),
    name: SkillName,
    description: z.string().trim().min(1).max(SKILL_DESCRIPTION_MAX),
    body: z.string().trim().min(1).max(SKILL_BODY_MAX),
    enabled: z.boolean().optional(),
  })
  .strict();
export type CreateSkillFromConventions = z.infer<typeof CreateSkillFromConventions>;

// ---- Agents ----
// 'openrouter' routes through the OpenAI-compatible API (OpenAIProvider with a
// custom baseURL) — used by the CI runner for cheap models (DeepSeek/GLM/MiniMax).
export const Provider = z.enum(['openai', 'anthropic', 'openrouter']);
export type Provider = z.infer<typeof Provider>;

// Review execution strategy (matches @devdigest/reviewer-core's ReviewStrategy):
//  - single-pass: send the WHOLE diff in ONE model call (default)
//  - map-reduce:  one model call PER changed file (for very large diffs)
//  - auto:        single-pass, switching to map-reduce when the diff is large
export const ReviewStrategy = z.enum(['single-pass', 'map-reduce', 'auto']);
export type ReviewStrategy = z.infer<typeof ReviewStrategy>;

// CI gate policy — when a review should BLOCK (REQUEST_CHANGES + fail the check)
// vs just comment. Deterministic from finding severities, NOT the model's verdict:
//  - never:    never block, always comment (advisory only)
//  - critical: block iff >=1 CRITICAL finding (default)
//  - warning:  block iff >=1 WARNING or CRITICAL finding
//  - any:      block iff >=1 finding of any severity
export const CiFailOn = z.enum(['never', 'critical', 'warning', 'any']);
export type CiFailOn = z.infer<typeof CiFailOn>;

export const Agent = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string(),
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  enabled: z.boolean(),
  version: z.number().int(),
  strategy: ReviewStrategy.default('single-pass'),
  ci_fail_on: CiFailOn.default('critical'),
  // Inject repo-intel context (repo skeleton + callers + rank note) into this
  // agent's review prompt. Default on; gated again by the global flag.
  repo_intel: z.boolean().default(true),
});
export type Agent = z.infer<typeof Agent>;

export const AgentSkillLink = z.object({
  agent_id: z.string(),
  skill_id: z.string(),
  order: z.number().int(),
});
export type AgentSkillLink = z.infer<typeof AgentSkillLink>;

// The immutable config snapshot captured in `agent_versions` whenever an agent's
// config changes (everything but `enabled`). Mirrors the shape written by the
// agents repository — provider/model/prompt/output_schema/strategy/gate/repo_intel
// plus the ordered skill ids linked at snapshot time. Used for reproducibility
// (eval replays a past version) and for surfacing an agent's edit history.
export const AgentVersionConfig = z.object({
  provider: Provider,
  model: z.string(),
  system_prompt: z.string(),
  output_schema: z.unknown().nullish(),
  strategy: ReviewStrategy,
  ci_fail_on: CiFailOn,
  repo_intel: z.boolean(),
  skills: z.array(z.string()),
});
export type AgentVersionConfig = z.infer<typeof AgentVersionConfig>;

export const AgentVersion = z.object({
  agent_id: z.string(),
  version: z.number().int(),
  config: AgentVersionConfig,
  created_at: z.string(),
});
export type AgentVersion = z.infer<typeof AgentVersion>;
