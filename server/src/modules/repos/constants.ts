/**
 * F1 — repos module constants (extracted from routes.ts; no behaviour change).
 */

/** JobRunner kind for the asynchronous `git clone` job (declared in _shared/job-kinds.ts). */
export { CLONE_JOB_KIND } from '../_shared/job-kinds.js';

/**
 * Spec 005, rule 12: the `trigger` of a clone job enqueued because a GitHub
 * call worked after an access-type clone failure. A failed job with this
 * trigger is never retried automatically again (the loop guard).
 */
export const ACCESS_RESTORED_TRIGGER = 'access_restored';

/** Clone depth — shallow clone (latest commit only) keeps imports fast. */
export const CLONE_DEPTH = 1;

/**
 * Parse `owner`/`repo` from a GitHub URL — supports both
 * `https://github.com/owner/repo(.git)` and `git@github.com:owner/repo.git`.
 */
export const GITHUB_URL_REGEX = /github\.com[/:]([^/]+)\/([^/.]+)(?:\.git)?\/?$/;

