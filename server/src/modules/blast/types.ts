import type { BlastDegradedReason } from '@devdigest/shared';

/*
 * Structural copies of what blast reads from the repo-intel facade. A module may
 * not import a sibling module (lint:arch), so the port is declared here, on the
 * consumer side; the facade result is assignable to these shapes.
 */

export interface BlastSourceChangedSymbol {
  file: string;
  name: string;
  kind: string;
}

export interface BlastSourceCaller {
  file: string;
  symbol: string;
  /** The changed symbol this caller reaches. */
  viaSymbol: string;
  line: number;
  rank: number;
}

export interface BlastSource {
  changedSymbols: BlastSourceChangedSymbol[];
  callers: BlastSourceCaller[];
  factsByFile?: Record<string, { endpoints: string[]; crons: string[] }>;
  degraded?: boolean;
  reason?: string;
  limits: { maxCallersPerSymbol: number; bfsDepth: number };
}

export interface BlastIndexInfo {
  status: 'full' | 'partial' | 'degraded' | 'failed';
  lastIndexedSha: string;
  reason?: string;
  degradedReason?: string;
}

export interface BlastPullRef {
  id: string;
  repoId: string;
  number: number;
}

export interface PriorPull {
  number: number;
  title: string;
  author: string;
  updatedAt: Date | null;
  openedAt: Date | null;
  /** Changed files this pull request also touched. */
  overlap: string[];
}

export interface IndexVerdict {
  degraded: boolean;
  reason: BlastDegradedReason | null;
}
