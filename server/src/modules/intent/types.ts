import type {
  IntentConfidence,
  IntentSource,
  IntentSourceKind,
} from '@devdigest/shared';

/** The pull request fields the classifier reads. */
export interface IntentPullInput {
  number: number;
  title: string;
  body: string | null;
}

/** A reference found in a PR description, before any fetch. */
export interface LinkedRef {
  kind: IntentSourceKind;
  /** Display and de-duplication key: `owner/repo#N`, a repo path, or a URL. */
  ref: string;
  /** github_issue only: a number in the PR's own repository, unless `skipReason` is set. */
  number?: number;
  /** repo_file only; normalised, relative, no `..`. */
  path?: string;
  /** Set when the reference must not be fetched; it is then recorded as unavailable. */
  skipReason: string | null;
}

/** A source after resolving: the stored shape plus the text when it was used. */
export interface ResolvedSource extends IntentSource {
  text?: string;
}

/** One structured log record per classification (`intent: classified`). */
export interface IntentComputeLog {
  prId: string;
  provider: string;
  model: string;
  sources: Pick<IntentSource, 'kind' | 'ref' | 'status' | 'reason' | 'bytes'>[];
  confidence: IntentConfidence;
  inputTokens: number;
  fullDiffTokens: number;
  savedTokens: number;
  savedPct: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number;
  durationMs: number;
}
