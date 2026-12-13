import type { OnboardingSectionKind, Provider, ReasoningEffort } from '@devdigest/shared';

/** Feature id of the model choice in Settings ("Onboarding Tour"). */
export const ONBOARDING_FEATURE_ID = 'onboarding';

/** Fixed section titles (the client words its own headings from the kind). */
export const SECTION_TITLES: Record<OnboardingSectionKind, string> = {
  architecture_overview: 'Architecture overview',
  critical_paths: 'Critical paths',
  how_to_run: 'How to run locally',
  guided_reading: 'Guided reading path',
  first_tasks: 'First tasks',
};

/** Files of the reading path and chains of the critical paths sent to the model. */
export const READING_FILES_MAX = 10;
export const CHAINS_MAX = 5;
/** Fitting to the budget never trims the reading path or the chains below this. */
export const MIN_KEPT = 5;

/** Approximate input budget of the one model call, in tokens (AC-18). */
export const INPUT_TOKEN_BUDGET = 5000;
/** Reasoning tokens count against max_tokens: a reasoning model can spend 3000 before the JSON starts. */
export const OUTPUT_MAX_TOKENS = 8000;
/** The service enforces this limit itself (REC5). */
export const LLM_TIMEOUT_MS = 120_000;
export const LLM_TEMPERATURE = 0.2;
/** The tour is assembled from the given facts: reasoning only adds cost (OpenRouter; others ignore it). */
export const LLM_REASONING: { effort: ReasoningEffort } = { effort: 'none' };

/** Secret that holds each provider's API key. */
export const PROVIDER_KEY: Record<Provider, string> = {
  openrouter: 'OPENROUTER_API_KEY',
  openai: 'OPENAI_API_KEY',
  anthropic: 'ANTHROPIC_API_KEY',
};
