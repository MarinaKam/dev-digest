/** Fixed values of the eval module. */

/** Trials of one run that call the model at the same time (D-P10). */
export const EVAL_CONCURRENCY = 3;
/** Requests a minute to the route that starts a run (NFR-1); a draft is not limited. */
export const EVAL_RATE_LIMIT_PER_MINUTE = 10;
/** Runs shown in the dashboard feed. */
export const EVAL_FEED_LIMIT = 20;
/** Runs of one agent kept in the history list. */
export const EVAL_HISTORY_LIMIT = 100;
/** Largest request body of an eval route, in bytes (2 MiB). */
export const EVAL_BODY_LIMIT_BYTES = 2 * 1024 * 1024;
/** The reason of a run that was still `running` when the server started (AC-31). */
export const EVAL_RESTART_REASON = 'interrupted by a server restart';
/** Most files of one pasted diff: the engine makes one model call per file in map-reduce mode. */
export const EVAL_DIFF_FILES_MAX = 100;
