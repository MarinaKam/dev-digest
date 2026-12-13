import type { BlastDegradedReason } from '@devdigest/shared';

/** How many earlier pull requests touching the same files the response lists (D5). */
export const PRIOR_PRS_LIMIT = 10;

/**
 * Limits reported when the facade threw and could not say what it applied.
 * Zero means "unknown", not "no callers allowed".
 */
export const UNKNOWN_LIMITS = { maxCallersPerSymbol: 0, bfsDepth: 0 } as const;

/** Mirror of the contract's `BlastDegradedReason`; a typed list so a new reason fails typecheck here. */
export const DEGRADED_REASONS: readonly BlastDegradedReason[] = [
  'flag_off',
  'index_failed',
  'index_partial',
  'repo_too_large',
  'no_data',
  'read_error',
];
