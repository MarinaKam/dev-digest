import type {
  BlastCaller,
  BlastDegradedReason,
  BlastRadius,
  DownstreamImpact,
  PrHistoryItem,
} from '@devdigest/shared';
import { DEGRADED_REASONS } from './constants.js';
import type {
  BlastIndexInfo,
  BlastSource,
  IndexVerdict,
  PriorPull,
} from './types.js';

function asReason(value: string | undefined): BlastDegradedReason | null {
  return DEGRADED_REASONS.find((reason) => reason === value) ?? null;
}

/** D4: what the index state of the repo means for this response. */
export function indexVerdict(info: BlastIndexInfo): IndexVerdict {
  switch (info.status) {
    case 'full':
      return { degraded: false, reason: null };
    case 'partial':
      return { degraded: true, reason: 'index_partial' };
    case 'failed':
      return { degraded: true, reason: 'index_failed' };
    case 'degraded':
      return {
        degraded: true,
        reason: asReason(info.degradedReason) ?? asReason(info.reason) ?? 'no_data',
      };
  }
}

function sortedUnion(lists: string[][]): string[] {
  return [...new Set(lists.flat())].sort();
}

/**
 * One group per distinct changed-symbol name. A caller that lives in the file
 * which declares the symbol is dropped (P2.5). Groups are ordered by D13: max
 * caller rank desc (no callers last), caller count desc, name asc.
 */
export function groupDownstream(source: BlastSource): DownstreamImpact[] {
  const facts = source.factsByFile ?? {};
  const names = [...new Set(source.changedSymbols.map((symbol) => symbol.name))];

  const groups = names.map((name) => {
    const ownFiles = new Set(
      source.changedSymbols.filter((symbol) => symbol.name === name).map((symbol) => symbol.file),
    );
    const seen = new Set<string>();
    const ranked: Array<{ caller: BlastCaller; rank: number }> = [];
    for (const row of source.callers) {
      if (row.viaSymbol !== name || ownFiles.has(row.file)) continue;
      const key = `${row.file}:${row.line}:${row.symbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      ranked.push({
        rank: row.rank,
        caller: {
          name: row.symbol,
          file: row.file,
          line: row.line,
          endpoints: [...(facts[row.file]?.endpoints ?? [])],
          crons: [...(facts[row.file]?.crons ?? [])],
        },
      });
    }
    const callers = ranked.map((entry) => entry.caller);
    const impact: DownstreamImpact = {
      symbol: name,
      callers,
      endpoints_affected: sortedUnion(callers.map((caller) => caller.endpoints)),
      crons_affected: sortedUnion(callers.map((caller) => caller.crons)),
    };
    const maxRank = ranked.length === 0 ? Number.NEGATIVE_INFINITY : Math.max(...ranked.map((e) => e.rank));
    return { impact, maxRank };
  });

  return groups
    .sort(
      (a, b) =>
        (a.maxRank === b.maxRank ? 0 : a.maxRank > b.maxRank ? -1 : 1) ||
        b.impact.callers.length - a.impact.callers.length ||
        (a.impact.symbol < b.impact.symbol ? -1 : a.impact.symbol > b.impact.symbol ? 1 : 0),
    )
    .map((group) => group.impact);
}

/** "2 symbols · 5 callers · 4 endpoints · 2 crons" */
export function blastSummary(downstream: DownstreamImpact[]): string {
  const callers = downstream.reduce((sum, group) => sum + group.callers.length, 0);
  const endpoints = new Set(downstream.flatMap((group) => group.endpoints_affected));
  const crons = new Set(downstream.flatMap((group) => group.crons_affected));
  return `${downstream.length} symbols · ${callers} callers · ${endpoints.size} endpoints · ${crons.size} crons`;
}

/** D5: there is no `merged_at` column, so the best date we hold stands in. */
export function toHistoryItems(rows: PriorPull[]): PrHistoryItem[] {
  return rows.map((row) => ({
    pr_number: row.number,
    title: row.title,
    merged_at: (row.updatedAt ?? row.openedAt)?.toISOString() ?? '',
    author: row.author,
    files_overlap: row.overlap,
    notes: '',
  }));
}

export function toBlastRadius(input: {
  source: BlastSource;
  verdict: IndexVerdict;
  info: BlastIndexInfo;
  history: PrHistoryItem[];
}): BlastRadius {
  const { source, verdict, info, history } = input;
  const downstream = groupDownstream(source);
  return {
    changed_symbols: source.changedSymbols.map(({ name, file, kind }) => ({ name, file, kind })),
    downstream,
    summary: blastSummary(downstream),
    degraded: verdict.degraded || source.degraded === true,
    reason: verdict.reason ?? asReason(source.reason),
    index_status: info.status,
    indexed_sha: info.lastIndexedSha || null,
    history,
    limits: {
      max_callers_per_symbol: source.limits.maxCallersPerSymbol,
      bfs_depth: source.limits.bfsDepth,
    },
  };
}
