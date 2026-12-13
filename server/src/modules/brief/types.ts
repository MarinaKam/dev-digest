import type { BriefMissing, BriefModelOutput, Intent, SmartDiffRole } from '@devdigest/shared';
import type { TrimStep } from './constants.js';

/** Inclusive new-file line range. */
export type LineRange = [number, number];

/** One changed file as the model sees it: no patch, no content. */
export interface BriefFile {
  path: string;
  additions: number;
  deletions: number;
  role: SmartDiffRole;
  /** AC-44: changed new-file line ranges `[start, end]` from the hunk headers; numbers only, never hunk text. */
  ranges: LineRange[];
}

export interface BriefIssue {
  number: number;
  title: string;
  body: string;
  state: string;
}

export interface BriefSpec {
  path: string;
  text: string;
}

export interface BriefCaller {
  symbol: string;
  name: string;
  file: string;
  line: number;
}

export interface BriefBlast {
  /** The server's one-line summary; never trimmed. */
  summary: string;
  /** Files of the changed symbols. */
  symbolFiles: string[];
  callers: BriefCaller[];
}

export interface BriefFacts {
  title: string;
  description: string;
  intent: Intent | null;
  blast: BriefBlast | null;
  files: BriefFile[];
  /** Files of the secondary roles replaced by a count (trim step `secondary_files`). */
  omittedRoles: Partial<Record<SmartDiffRole, number>>;
  /** `core`/`wiring` files left out by the `files_capped` step. */
  filesOmitted: number;
  linkedIssue: BriefIssue | null;
  specs: BriefSpec[];
}

export interface FittedBrief {
  facts: BriefFacts;
  tokens: number;
  trimmed: TrimStep[];
}

/** Token counter of the server's tokenizer. */
export type CountTokens = (text: string) => number;

/** What a generation hands to the service after validation. */
export interface BriefGeneration {
  output: BriefModelOutput;
  intent: Intent | null;
  blastSummary: string | null;
  missing: BriefMissing[];
  trimmed: TrimStep[];
  droppedRefs: number;
  inputTokens: number;
  provider: string;
  model: string;
  attempts: number;
  tokensIn: number;
  tokensOut: number;
  reasoningTokens: number | null;
  costUsd: number | null;
  headSha: string;
  durationMs: number;
}

/** Usage of a call, as far as it is known. */
export interface BriefUsage {
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  reasoningTokens?: number | null;
}

/** AC-20 record of `brief: generated` / `brief: failed`. */
export interface BriefLogRecord {
  pr_id: string;
  provider: string;
  model: string;
  attempts: number;
  tokens_in: number | null;
  tokens_out: number | null;
  reasoning_tokens: number | null;
  cost_usd: number | null;
  input_tokens: number | null;
  trimmed: TrimStep[];
  dropped_refs: number;
  snapped_lines: number;
  missing: BriefMissing[];
  head_sha: string;
  duration_ms: number;
}
