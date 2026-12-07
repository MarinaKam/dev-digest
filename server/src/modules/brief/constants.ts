import type { Provider, ReasoningEffort } from '@devdigest/shared';

/** Feature id of the model choice in Settings ("PR Brief"). */
export const BRIEF_FEATURE_ID = 'risk_brief';

/** NFR-1: input budget of the one model call, all messages, in tokens. */
export const BRIEF_INPUT_BUDGET = 8000;

/** AC-22: caps of the stored brief. */
export const BRIEF_RISKS_MAX = 6;
export const BRIEF_FOCUS_MAX = 6;
export const BRIEF_SUMMARY_MAX = 600;

/** Values the model is asked to use for `risks[].kind` (the contract stays `z.string()`; the client falls back for unknown kinds). */
export const BRIEF_RISK_KINDS = ['security', 'deps', 'perf', 'db_migration', 'breaking_api', 'other'] as const;

/** AC-44: changed line ranges listed per PR file in the model input (the largest ones are kept). */
export const BRIEF_RANGES_MAX = 8;

/** NFR-4: the service enforces this limit itself. */
export const BRIEF_LLM_TIMEOUT_MS = 60_000;
export const BRIEF_LLM_TEMPERATURE = 0.2;
/** The brief is assembled from the given facts: reasoning only adds cost (OpenRouter; others ignore it). */
export const BRIEF_LLM_REASONING: { effort: ReasoningEffort } = { effort: 'none' };

/** Secret that holds each provider's API key. */
export const PROVIDER_KEY: Record<Provider, string> = {
  openrouter: 'OPENROUTER_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};

/** Same pattern as `OctokitGitHubClient.resolveLinkedIssue` (`#123`, `closes #123`). */
export const ISSUE_REFERENCE_PATTERN = /(?:closes|fixes|resolves)?\s*#(\d+)/i;

/** Names of the trim steps recorded in `trimmed[]`, in NFR-1 order. */
export const TRIM_STEPS = {
  specs: 'specs',
  linkedIssueBody: 'linked_issue_body',
  description: 'description',
  blastCallers: 'blast_callers',
  secondaryFiles: 'secondary_files',
  filesCapped: 'files_capped',
  overBudgetCut: 'over_budget_cut',
} as const;
export type TrimStep = (typeof TRIM_STEPS)[keyof typeof TRIM_STEPS];

/** What a truncating trim step leaves of the linked issue body / PR description. */
export const TRIM_TEXT_CHARS = 500;
/** Marks a text the `over_budget_cut` step shortened. */
export const TRUNCATION_MARK = '…';
/** Blast callers kept by the `blast_callers` step. */
export const TRIM_CALLERS_KEPT = 5;

/** Rate limit of the generate route. */
export const BRIEF_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;
