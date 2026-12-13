/** Listing cap per repository (NFR-2). */
export const MAX_LISTED_DOCS = 2000;

/** Largest saved document, in UTF-8 bytes (NFR-8). */
export const MAX_SAVE_BYTES = 204_800;

/** Documents whose tokens are counted at the same time on a cold cache. */
export const TOKEN_READ_CONCURRENCY = 32;

/** Entries of the token cache before it is emptied (REC3); bounds the memory of a long-lived server. */
export const TOKEN_CACHE_MAX_ENTRIES = 20_000;

/** Longest a Reindex request waits for the sync with GitHub (fetch + reset). */
export const REINDEX_TIMEOUT_MS = 60_000;

/** Rate limit of the reindex route. */
export const REINDEX_RATE_LIMIT = { max: 10, timeWindow: '1 minute' } as const;
