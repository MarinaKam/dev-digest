import { z } from 'zod';
import { Verdict, Finding, Severity, FindingCategory } from './findings.js';
import {
  EvalOwnerKind,
  Conformance,
  Provider,
  ReviewStrategy,
  CiFailOn,
} from './knowledge.js';

/**
 * A4 — Eval / CI / Compose / Conformance API contracts (L06).
 *
 * These EXTEND the barrel; they do not modify existing contract files. The base
 * `EvalOwnerKind`, `Conformance` live in `knowledge.ts`;
 * here we add the *API-facing* request/response shapes (records persisted in
 * `eval_runs`, `composed_reviews`, `ci_installations`, `ci_runs`,
 * `conformance_checks`) plus the eval-dashboard aggregate.
 */

// ===========================================================================
// Eval — cases, runs, snapshot, dashboard
// ===========================================================================

export const EVAL_DIFF_MAX = 200_000;
export const EVAL_NAME_MAX = 80;
export const EVAL_TITLE_MAX = 300;
export const EVAL_BODY_MAX = 20_000;
export const EVAL_NOTES_MAX = 2_000;
export const EVAL_TRIALS_MAX = 5;
export const EVAL_HEAD_SHA_MAX = 64;

export const EvalExpectationType = z.enum(['must_find', 'must_not_flag']);
export type EvalExpectationType = z.infer<typeof EvalExpectationType>;

export const EvalExpectation = z.object({
  type: EvalExpectationType,
  file: z.string().min(1),
  start_line: z.number().int().positive().nullable(),
  end_line: z.number().int().positive().nullable(),
  severity: Severity.nullish(),
  category: FindingCategory.nullish(),
  title: z.string().nullish(),
});
export type EvalExpectation = z.infer<typeof EvalExpectation>;

export const EvalInputMeta = z.object({
  title: z.string(),
  body: z.string(),
  head_sha: z.string().nullish(),
});
export type EvalInputMeta = z.infer<typeof EvalInputMeta>;

/** Request-side meta: title and body are limited (NFR-4). */
const EvalInputMetaLimited = z.object({
  title: z.string().max(EVAL_TITLE_MAX),
  body: z.string().max(EVAL_BODY_MAX),
  head_sha: z.string().max(EVAL_HEAD_SHA_MAX).nullish(),
});

/** Create/update payload for an eval case (owner resolved by the route). */
export const EvalCaseInput = z.object({
  name: z.string().trim().min(1).max(EVAL_NAME_MAX),
  input_diff: z.string().max(EVAL_DIFF_MAX),
  input_meta: EvalInputMetaLimited,
  expectation: EvalExpectation.extend({ title: z.string().max(EVAL_TITLE_MAX).nullish() }),
  source_finding_id: z.string().uuid().nullish(),
  notes: z.string().max(EVAL_NOTES_MAX).nullish(),
});
export type EvalCaseInput = z.infer<typeof EvalCaseInput>;

/** A save: the case, and the test run whose result should be stored with it (AC-58). */
export const SaveEvalCaseInput = EvalCaseInput.extend({ trial_id: z.string().uuid().nullish() });
export type SaveEvalCaseInput = z.infer<typeof SaveEvalCaseInput>;

export const EvalCaseDraft = z.object({
  agent_id: z.string(),
  agent_name: z.string(),
  /** A response: nothing is limited here; the server cuts title and body before. */
  case: EvalCaseInput.extend({ input_diff: z.string(), input_meta: EvalInputMeta, expectation: EvalExpectation }),
});
export type EvalCaseDraft = z.infer<typeof EvalCaseDraft>;

export const EvalOutcome = z.enum(['passed', 'failed', 'error']);
export type EvalOutcome = z.infer<typeof EvalOutcome>;

export const EvalLastOutcome = z.object({
  /** `trial`: the test run saved with the case; it belongs to no run. */
  source: z.enum(['run', 'trial']),
  run_id: z.string().nullable(),
  outcome: EvalOutcome,
  trials: z.number().int(),
  trials_passed: z.number().int(),
  /** Kept findings on the expected lines, all trials. */
  matched: z.number().int(),
  outdated: z.boolean(),
});
export type EvalLastOutcome = z.infer<typeof EvalLastOutcome>;

export const EvalCase = z.object({
  id: z.string(),
  owner_kind: EvalOwnerKind,
  owner_id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalInputMeta,
  expectation: EvalExpectation,
  source_finding_id: z.string().nullable(),
  notes: z.string().nullable(),
  last_outcome: EvalLastOutcome.nullable(),
});
export type EvalCase = z.infer<typeof EvalCase>;

export const EvalCaseList = z.object({
  dataset_version: z.number().int(),
  cases: z.array(EvalCase),
});
export type EvalCaseList = z.infer<typeof EvalCaseList>;

export const EvalRunStatus = z.enum(['running', 'done', 'partial', 'failed']);
export type EvalRunStatus = z.infer<typeof EvalRunStatus>;

export const StartEvalRunInput = z.object({
  trials: z.number().int().min(1).max(EVAL_TRIALS_MAX).default(1),
});
export type StartEvalRunInput = z.infer<typeof StartEvalRunInput>;

const Ratio = z.number().min(0).max(1).nullable();

export const EvalRunSummary = z.object({
  id: z.string(),
  agent_id: z.string(),
  agent_name: z.string(),
  agent_version: z.number().int(),
  provider: Provider,
  model: z.string(),
  dataset_version: z.number().int(),
  trials: z.number().int(),
  status: EvalRunStatus,
  error: z.string().nullable(),
  started_at: z.string(),
  duration_ms: z.number().int().nullable(),
  trials_finished: z.number().int(),
  trials_total: z.number().int(),
  recall: Ratio,
  precision: Ratio,
  grounding_pass_rate: Ratio,
  findings_kept: z.number().int(),
  invalid_citations: z.number().int(),
  cases_passed: z.number().int(),
  cases_total: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
  cost_complete: z.boolean(),
});
export type EvalRunSummary = z.infer<typeof EvalRunSummary>;

export const EvalRunSkill = z.object({
  name: z.string(),
  version: z.number().int(),
  description: z.string(),
  body: z.string(),
});
export type EvalRunSkill = z.infer<typeof EvalRunSkill>;

export const EvalRunConfig = z.object({
  system_prompt: z.string(),
  strategy: ReviewStrategy,
  skills: z.array(EvalRunSkill),
});
export type EvalRunConfig = z.infer<typeof EvalRunConfig>;

export const EvalSnapshotCase = z.object({
  id: z.string(),
  name: z.string(),
  input_diff: z.string(),
  input_meta: EvalInputMeta,
  expectation: EvalExpectation,
});
export type EvalSnapshotCase = z.infer<typeof EvalSnapshotCase>;

export const EvalFindingLabel = z.enum(['match', 'in_zone', 'unlabelled']);
export type EvalFindingLabel = z.infer<typeof EvalFindingLabel>;

export const EvalTrialResult = z.object({
  case_id: z.string(),
  trial: z.number().int(),
  status: z.enum(['answered', 'error']),
  error: z.string().nullable(),
  pass: z.boolean().nullable(),
  kept: z.array(z.object({ finding: Finding, label: EvalFindingLabel })),
  dropped: z.array(z.object({ finding: Finding, reason: z.string() })),
  duration_ms: z.number().int(),
  tokens_in: z.number().int(),
  tokens_out: z.number().int(),
  cost_usd: z.number().nullable(),
});
export type EvalTrialResult = z.infer<typeof EvalTrialResult>;

/** A test run of one unsaved case (AC-55 to AC-60); `result` is null while it runs. */
export const EvalCaseTrial = z.object({
  id: z.string(),
  agent_id: z.string(),
  model: z.string(),
  status: z.enum(['running', 'finished']),
  result: EvalTrialResult.nullable(),
});
export type EvalCaseTrial = z.infer<typeof EvalCaseTrial>;

export const EvalRunDetail = EvalRunSummary.extend({
  config: EvalRunConfig,
  cases: z.array(EvalSnapshotCase),
  results: z.array(EvalTrialResult),
});
export type EvalRunDetail = z.infer<typeof EvalRunDetail>;

export const EvalDashboardAgent = z.object({
  id: z.string(),
  name: z.string(),
  model: z.string(),
  latest_run: EvalRunSummary.nullable(),
});
export type EvalDashboardAgent = z.infer<typeof EvalDashboardAgent>;

export const EvalDashboard = z.object({
  agents: z.array(EvalDashboardAgent),
  recent_runs: z.array(EvalRunSummary),
});
export type EvalDashboard = z.infer<typeof EvalDashboard>;

// ===========================================================================
// Compose Review
// ===========================================================================

export const ComposeReviewInput = z.object({
  /** Finding ids to fold into the draft (optional — body may be hand-written). */
  finding_ids: z.array(z.string()).default([]),
  /** Editable markdown body. If omitted, the server composes one from findings. */
  body: z.string().nullish(),
  verdict: Verdict.default('comment'),
  /** When true, attach selected findings as inline comments (path+line+body). */
  inline_comments: z.boolean().default(false),
});
export type ComposeReviewInput = z.infer<typeof ComposeReviewInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type ComposeReviewInputBody = z.input<typeof ComposeReviewInput>;

/** A persisted composed review (mirrors the `composed_reviews` row). */
export const ComposedReview = z.object({
  id: z.string(),
  pr_id: z.string(),
  body: z.string(),
  verdict: Verdict.nullable(),
  posted_at: z.string().nullable(),
  github_review_id: z.string().nullable(),
});
export type ComposedReview = z.infer<typeof ComposedReview>;

/** A preview (no GitHub side-effect) of what would be posted. */
export const ComposeReviewPreview = z.object({
  body: z.string(),
  verdict: Verdict,
  inline_comments: z.array(
    z.object({ path: z.string(), line: z.number().int(), body: z.string() }),
  ),
});
export type ComposeReviewPreview = z.infer<typeof ComposeReviewPreview>;

// ===========================================================================
// Export-to-CI + CI Runs
// ===========================================================================

export const CiTarget = z.enum(['gha', 'circle', 'jenkins', 'cli']);
export type CiTarget = z.infer<typeof CiTarget>;

/** One generated file in the CI bundle (path + editable contents). */
export const CiFile = z.object({
  path: z.string(),
  contents: z.string(),
  editable: z.boolean().default(true),
});
export type CiFile = z.infer<typeof CiFile>;

/**
 * AgentManifest — the agent contract shared by the studio and the CI runner.
 *
 * The studio (`CiService.agentYaml`) WRITES this shape to
 * `.devdigest/agents/<slug>.yaml`; the agent-runner READS it. Keeping one Zod
 * schema for both ends guarantees the formats never drift. `skills` are slugs
 * resolved to `.devdigest/skills/<slug>.md`.
 */
export const AgentManifest = z.object({
  name: z.string().min(1),
  provider: Provider.default('openrouter'),
  model: z.string().min(1),
  system_prompt: z.string(),
  // Tolerate both a missing key and an explicit `null` (YAML `skills:` with no
  // value parses to null, which `.default([])` does NOT catch) — normalize both
  // to an empty array so manifests without skills validate cleanly.
  skills: z
    .array(z.string())
    .nullish()
    .transform((v) => v ?? []),
  strategy: z.enum(['auto', 'single-pass', 'map-reduce']).default('auto'),
  // CI gate policy (see CiFailOn) — when the posted review should BLOCK
  // (REQUEST_CHANGES + fail the check) vs just comment. Default: block on critical.
  ci_fail_on: CiFailOn.default('critical'),
});
export type AgentManifest = z.infer<typeof AgentManifest>;
/** Caller-facing input type — `.default()` fields stay optional. */
export type AgentManifestInput = z.input<typeof AgentManifest>;

/** Request body for `POST /agents/:id/export-ci`. */
export const CiExportInput = z.object({
  repo: z.string().regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/), // owner/name
  target: CiTarget.default('gha'),
  /** "open_pr" opens a PR with the files; "files" just returns/persists them. */
  action: z.enum(['open_pr', 'files']).default('open_pr'),
  post_as: z.enum(['github_review', 'pr_comment', 'none']).default('github_review'),
  triggers: z.array(z.enum(['opened', 'synchronize', 'reopened'])).min(1).default(['opened', 'synchronize']),
  workflow_override: z.string().max(20_000).nullish(),
  preview_revision: z.string().nullish(),
  base: z.string().default('main'),
});
export type CiExportInput = z.infer<typeof CiExportInput>;
/** Caller-facing input type — `.default()` fields stay optional (web hooks). */
export type CiExportInputBody = z.input<typeof CiExportInput>;

/** A persisted CI installation (mirrors `ci_installations`). */
export const CiInstallation = z.object({
  id: z.string(),
  agent_id: z.string(),
  repo: z.string(),
  target_type: CiTarget,
  installed_at: z.string(),
  status: z.string().default('pending'),
  workflow_version: z.string().nullable().default(null),
  pr_url: z.string().nullable().default(null),
  ci_fail_on: CiFailOn.default('critical'),
});
export type CiInstallation = z.infer<typeof CiInstallation>;

/** Response of `POST /agents/:id/export-ci`. */
export const CiExport = z.object({
  installation: CiInstallation.nullable(),
  preview_revision: z.string(),
  files: z.array(CiFile),
  pr_url: z.string().nullable(),
});
export type CiExport = z.infer<typeof CiExport>;

export const CiRefreshResult = z.object({
  degraded: z.boolean(),
  imported: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  incomplete: z.boolean(),
  message: z.string().nullable(),
});
export type CiRefreshResult = z.infer<typeof CiRefreshResult>;

export const CiRunStatus = z.enum(['succeeded', 'failed', 'no_findings', 'running']);
export type CiRunStatus = z.infer<typeof CiRunStatus>;

/** A CI run row (mirrors `ci_runs`) — ingested from GitHub Actions artifacts. */
export const CiRun = z.object({
  id: z.string(),
  ci_installation_id: z.string().nullable(),
  pr_number: z.number().int().nullable(),
  ran_at: z.string().nullable(),
  status: z.string().nullable(),
  findings_count: z.number().int().nullable(),
  cost_usd: z.number().nullable(),
  github_url: z.string().nullable(),
  source: z.string().nullable(),
  agent: z.string().nullish(),
  duration_s: z.number().nullish(),
  repo: z.string(),
  agent_id: z.string().nullable(),
  verdict: Verdict.nullable(),
  reviewed_sha: z.string(),
  actions_job_url: z.string().nullable(),
  workflow_version: z.string().nullable(),
  ci_fail_on: CiFailOn,
});
export type CiRun = z.infer<typeof CiRun>;

/**
 * The artifact shape uploaded by the CI action (`devdigest-result.json`).
 * Ingested back on refresh to populate `ci_runs` (L06).
 */
export const CiResultArtifact = z.object({
  findings_count: z.number().int(),
  critical: z.number().int().nullish(),
  warning: z.number().int().nullish(),
  suggestion: z.number().int().nullish(),
  cost_usd: z.number().nullable(),
  duration_ms: z.number().int().nullish(),
  agent: z.string(),
  version: z.string().nullish(),
  pr_number: z.number().int().nullish(),
});
export type CiResultArtifact = z.infer<typeof CiResultArtifact>;

// ===========================================================================
// Conformance (PRD ↔ PR) — API record (the analysis shape is `Conformance`)
// ===========================================================================

/** Request body for `POST /pulls/:id/conformance`. */
export const ConformanceInput = z.object({
  /** Spec path/id to compare against; if omitted, the first available spec. */
  spec: z.string().nullish(),
  provider: z.enum(['openai', 'anthropic', 'openrouter']).nullish(),
  model: z.string().nullish(),
});
export type ConformanceInput = z.infer<typeof ConformanceInput>;

/** A persisted conformance check (mirrors `conformance_checks` + the report). */
export const ConformanceReport = z.object({
  id: z.string(),
  pr_id: z.string(),
  report: Conformance,
});
export type ConformanceReport = z.infer<typeof ConformanceReport>;

// ===========================================================================
// Hooks (Secret-Leak + Phantom-API detectors) — emit grounding-exempt findings
// ===========================================================================

export const HookKind = z.enum(['secret_leak', 'phantom']);
export type HookKind = z.infer<typeof HookKind>;

/** Result of running the built-in detectors over a PR. */
export const HookScanResult = z.object({
  pr_id: z.string(),
  review_id: z.string().nullable(),
  findings: z.array(Finding),
});
export type HookScanResult = z.infer<typeof HookScanResult>;
