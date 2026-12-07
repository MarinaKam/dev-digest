import type {
  OnboardingDegradedReason,
  OnboardingPartialReason,
  OnboardingTour,
  OnboardingTourSection,
  RepoIndexStatus,
} from '@devdigest/shared';

/**
 * Plain input shapes. They mirror what the repo-intel facade returns
 * (`IndexState`, `RankedFileRow`, `RepoFacts`) without importing it: the facade
 * results are structurally compatible and the service passes them in.
 */
export interface IndexSummary {
  status: RepoIndexStatus;
  lastIndexedSha: string;
  filesIndexed: number;
  filesSkipped?: number;
  /** Files over the indexer's cap. */
  filesBounded?: number;
  partialReason?: OnboardingPartialReason | null;
}

export interface RankedFile {
  path: string;
  pagerank: number;
  hotness: number;
  rank: number;
  percentile: number;
}

export interface RepoFactsInput {
  languages: { name: string; files: number }[];
  manifests: string[];
  dependencies: string[];
  folders: { path: string; files: number }[];
  commands: { command: string; source: string }[];
  routes: { route: string; file: string }[];
}

/** Everything the tour is built from: the index summary, the ranking and the repo facts. */
export interface OnboardingFacts {
  index: IndexSummary;
  /** Ranked files, best first, in facade order. The reading path is its head. */
  ranked: RankedFile[];
  /** Dependency chains, each a list of repo-relative paths. */
  chains: string[][];
  repo: RepoFactsInput;
}

/** The five sections without the model's text (`why` and `note` are null). */
export type Skeleton = OnboardingTourSection[];

export type CallDecision =
  | { call: true }
  | { call: false; reason: Extract<OnboardingDegradedReason, 'index_not_full' | 'no_rank'> };

/** What one generation produced, before it becomes a tour and a log line. */
export interface GenerationOutcome {
  outcome: 'narrative' | 'skeleton';
  /** Null for a narrative. */
  reason: OnboardingDegradedReason | null;
  sections: OnboardingTourSection[];
  /** Model items removed by grounding. */
  itemsDropped: number;
  llmCalls: 0 | 1;
  /** `provider/model`. */
  model: string | null;
  tokensIn: number | null;
  tokensOut: number | null;
  costUsd: number | null;
  /** Reasoning tokens inside `tokensOut`; null when unknown. */
  reasoningTokens: number | null;
  /** Estimated input tokens of the prompt, null when no call was prepared. */
  inputTokensEstimate: number | null;
}

/** The one structured log line of a generation (AC-27). Holds no prompt or file text. */
export interface GenerationLogRecord {
  repo: string;
  model: string | null;
  llm_calls: 0 | 1;
  tokens_in: number | null;
  tokens_out: number | null;
  cost_usd: number | null;
  reasoning_tokens: number | null;
  duration_ms: number;
  items_dropped: number;
  outcome: string;
  tokens_estimate: number | null;
}

/** Domain shape the repository returns for the stored tour. */
export interface StoredTourRow {
  repoId: string;
  tour: OnboardingTour;
  generatedAt: Date;
}
