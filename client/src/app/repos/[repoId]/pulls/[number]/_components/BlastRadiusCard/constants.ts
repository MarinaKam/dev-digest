/** Query parameter that holds the active view (`?blast=graph`); absent means the tree. */
export const VIEW_PARAM = "blast";

/** Give up waiting for a re-sync to finish and re-read the blast radius anyway. */
export const RESYNC_POLL_TIMEOUT_MS = 120_000;
