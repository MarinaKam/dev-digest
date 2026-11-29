import type { RepoAccessCode, RepoAccessProblem } from '@devdigest/shared';

/**
 * Spec 005 — why GitHub cannot be reached for a repo. Pure rules: a git error
 * text or a GitHub error goes in, a code comes out. Only the code ever leaves
 * the server; the text it was read from does not.
 *
 * Shared by `repos` (clone jobs) and `pulls` (PR-list sync), so it lives in
 * `_shared` rather than in either module.
 */

/** Git output patterns, checked in this order; the first match wins. */
const GIT_PATTERNS: readonly [RegExp, RepoAccessCode][] = [
  [
    /returned error: 401|authentication failed|could not read username|invalid username or password|bad credentials/i,
    'auth_failed',
  ],
  [/returned error: 403|write access to repository not granted|permission to \S+ denied/i, 'no_access'],
  [/repository not found|returned error: 404/i, 'not_found'],
  [
    /could not resolve host|failed to connect|connection (timed out|refused)|operation timed out|network is unreachable|returned error: 5\d\d/i,
    'network',
  ],
];

const NETWORK_ERROR_CODES = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'ENOTFOUND', 'EAI_AGAIN']);
const NETWORK_MESSAGE = /fetch failed|timed out|socket hang up|getaddrinfo|network/i;

/**
 * Codes that say the token cannot reach this repository, as opposed to a
 * passing failure (`network`, `unknown`). A clone that failed with one is
 * retried once a GitHub call works (rule 12); a PR-list sync that fails with
 * one lists nothing (rule 8).
 */
const ACCESS_CODES: ReadonlySet<RepoAccessCode> = new Set(['no_access', 'not_found', 'auth_failed']);

export function isAccessCode(code: RepoAccessCode): boolean {
  return ACCESS_CODES.has(code);
}

/** Most specific first: when two sources disagree, the earlier code wins. */
const SPECIFICITY: readonly RepoAccessCode[] = [
  'auth_failed',
  'no_access',
  'not_found',
  'network',
  'unknown',
];

/** Classify the (redacted) output of a failed git command. */
export function classifyGitError(text: string | null | undefined): RepoAccessCode {
  if (!text) return 'unknown';
  return GIT_PATTERNS.find(([pattern]) => pattern.test(text))?.[1] ?? 'unknown';
}

/** Classify an error thrown by the GitHub client, by its HTTP status first. */
export function classifyGitHubError(err: unknown): RepoAccessCode {
  if (!(err instanceof Error)) return 'unknown';
  const { status, code } = err as { status?: unknown; code?: unknown };
  if (typeof status === 'number') {
    if (status === 401) return 'auth_failed';
    // A rate-limited request is not an access problem of this repo.
    if (status === 403) return /rate limit/i.test(err.message) ? 'unknown' : 'no_access';
    if (status === 404) return 'not_found';
    if (status >= 500) return 'network';
    return 'unknown';
  }
  if (typeof code === 'string' && NETWORK_ERROR_CODES.has(code)) return 'network';
  return NETWORK_MESSAGE.test(err.message) ? 'network' : 'unknown';
}

/** One problem per repo: the more specific code, and on a tie the newer one. */
export function pickAccessProblem(
  a: RepoAccessProblem | null,
  b: RepoAccessProblem | null,
): RepoAccessProblem | null {
  if (!a || !b) return a ?? b;
  const rank = SPECIFICITY.indexOf(a.code) - SPECIFICITY.indexOf(b.code);
  if (rank !== 0) return rank < 0 ? a : b;
  return Date.parse(b.at) > Date.parse(a.at) ? b : a;
}
