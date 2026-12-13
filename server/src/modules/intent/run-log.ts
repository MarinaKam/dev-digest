/**
 * Live Log lines for the intent step of a review run. Pure: plain values in,
 * strings out. The run log shows the message text only, so every fact the user
 * needs is in the text.
 *
 * Nothing here receives the PR body, a source's text or a diff. A reference
 * and a reason can still carry attacker-controlled text (they come from the PR
 * description or a provider error), so each goes through `oneLine`, and an
 * external URL loses its userinfo, query and fragment.
 */
import type { IntentConfidence, IntentSource } from '@devdigest/shared';
import { ONE_LINE_MAX_TEXT, oneLine } from '../_shared/one-line.js';
import { redactSecrets } from '../_shared/redact.js';
import { stripUrlCredentials } from '../_shared/repo-url.js';

export const INTENT_LOG_MAX_SOURCES = 10;
export const INTENT_LOG_MAX_TEXT = ONE_LINE_MAX_TEXT;

type LoggedSource = Pick<IntentSource, 'kind' | 'ref' | 'status' | 'reason'>;

export interface IntentModelChoice {
  provider: string;
  model: string;
}

interface IntentCounts {
  confidence: IntentConfidence;
  inScope: number;
  outOfScope: number;
}

/** The token figures of one classification (a subset of the classified record). */
export interface IntentTokenRecord {
  inputTokens: number;
  fullDiffTokens: number;
  savedTokens: number;
  savedPct: number;
  tokensIn: number;
  tokensOut: number;
}

export { oneLine };

/** A reference safe to print: no URL userinfo, query or fragment, one line, capped. */
export function safeRef(source: Pick<IntentSource, 'kind' | 'ref'>): string {
  if (source.kind !== 'external_url') return oneLine(source.ref);
  const stripped = stripUrlCredentials(source.ref);
  try {
    const url = new URL(stripped);
    url.search = '';
    url.hash = '';
    return oneLine(url.toString());
  } catch {
    // An unparseable URL (e.g. an invalid port) keeps its userinfo after
    // stripUrlCredentials, so scrub it like any other text before logging.
    return oneLine(redactSecrets(stripped.split(/[?#]/)[0] ?? ''));
  }
}

function formatSource(source: LoggedSource): string {
  const head = `${source.kind} ${safeRef(source)} ${source.status}`;
  if (source.status === 'used' || !source.reason) return head;
  return `${head} (${oneLine(source.reason)})`;
}

export function formatIntentSources(sources: readonly LoggedSource[]): string {
  if (sources.length === 0) return 'Intent sources — none linked in the PR description';
  const used = sources.filter((s) => s.status === 'used').length;
  const shown = sources.slice(0, INTENT_LOG_MAX_SOURCES).map(formatSource);
  const extra = sources.length - shown.length;
  const more = extra > 0 ? `; +${extra} more` : '';
  return `Intent sources — ${used}/${sources.length} used: ${shown.join('; ')}${more}`;
}

function counts({ confidence, inScope, outOfScope }: IntentCounts): string {
  return `confidence ${confidence}, ${inScope} in scope, ${outOfScope} out of scope`;
}

export function formatIntentCached(input: IntentCounts): string {
  return `Intent loaded from cache — no model call (the stored intent does not record its model); ${counts(input)}`;
}

export function formatIntentReady(
  input: IntentCounts & { choice: IntentModelChoice; reportedModel?: string | undefined },
): string {
  const { choice, reportedModel } = input;
  const named = `${oneLine(choice.provider)}/${oneLine(choice.model)}`;
  const model =
    reportedModel && reportedModel !== choice.model
      ? `${named} (provider reported ${oneLine(reportedModel)})`
      : named;
  return `Intent ready — model ${model}; ${counts(input)}`;
}

export function formatIntentTokens(record: IntentTokenRecord | undefined): string {
  if (!record) {
    return 'Intent tokens — not measured for this run (it joined a classification already in progress)';
  }
  return `Intent tokens — classifier input ~${record.inputTokens} vs full diff ~${record.fullDiffTokens} (saved ${record.savedTokens}, ${record.savedPct}%); provider reported ${record.tokensIn} in / ${record.tokensOut} out`;
}

export function formatIntentFailed(input: {
  choice: IntentModelChoice | undefined;
  reason: string;
  /** Present when a call was paid for but its answer failed the schema. */
  usage?: { tokensIn: number; tokensOut: number; costUsd: number | null } | undefined;
}): string {
  const model = input.choice
    ? `model ${oneLine(input.choice.provider)}/${oneLine(input.choice.model)}`
    : 'model not resolved';
  const cost = input.usage?.costUsd == null ? 'unknown' : `$${input.usage.costUsd}`;
  const billed = input.usage
    ? `; billed ${input.usage.tokensIn} in / ${input.usage.tokensOut} out, cost ${cost}`
    : '';
  return `Intent unavailable — ${model}; reason: ${oneLine(input.reason)}${billed}`;
}

/** The sources as structured `data`: same safety as the message text. */
export function safeSourcesForLog(
  sources: readonly LoggedSource[],
): { kind: IntentSource['kind']; ref: string; status: IntentSource['status']; reason: string | null }[] {
  return sources.map((s) => ({
    kind: s.kind,
    ref: safeRef(s),
    status: s.status,
    reason: s.reason ? oneLine(redactSecrets(s.reason)) : null,
  }));
}
