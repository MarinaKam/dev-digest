import { ApiError } from "@/lib/api";
import type { ReviewRecord, Verdict } from "@devdigest/shared";

/** What the verdict banner shows about the newest completed review. */
export interface LatestReview {
  verdict: Verdict;
  score: number | null;
  findingsCount: number;
  blockers: number;
}

/** Error codes that have their own message under `brief.error`. */
const KNOWN_ERROR_CODES = ["llm_unavailable", "llm_failed", "brief_invalid_output", "pr_files_unavailable"];

/** Message key (under `brief.error`) for a stored error code; unknown codes read "unknown". */
export function errorKey(code: string | null | undefined): string {
  return code && KNOWN_ERROR_CODES.includes(code) ? code : "unknown";
}

/**
 * Message key (under `brief.error`) for a generate request that failed before or outside the
 * service, or null when the server's own `last_error` words it. A 429 and a network error never
 * set `last_error`, so they always read locally; any other HTTP failure only when the server
 * stored no error.
 */
export function requestErrorKey(error: unknown, hasServerError: boolean): "rateLimited" | "requestFailed" | null {
  if (error == null) return null;
  if (error instanceof ApiError) {
    if (error.status === 429) return "rateLimited";
    return hasServerError ? null : "requestFailed";
  }
  return "requestFailed";
}

/** First 7 characters of a commit sha. */
export function shortSha(sha: string): string {
  return sha.slice(0, 7);
}

/**
 * The newest completed `kind: "review"` across agents, by `created_at`.
 * Counts like the Agent runs tab: every finding, and open (not dismissed)
 * CRITICAL findings as blockers. A review without a verdict is not completed.
 */
export function pickLatestReview(reviews: ReviewRecord[]): LatestReview | null {
  let latest: ReviewRecord | null = null;
  let latestTs = Number.NEGATIVE_INFINITY;
  for (const review of reviews) {
    if (review.kind !== "review" || review.verdict == null) continue;
    const ts = Date.parse(review.created_at);
    const rank = Number.isNaN(ts) ? Number.NEGATIVE_INFINITY : ts;
    if (latest == null || rank > latestTs) {
      latest = review;
      latestTs = rank;
    }
  }
  if (latest?.verdict == null) return null;
  return {
    verdict: latest.verdict,
    score: latest.score,
    findingsCount: latest.findings.length,
    blockers: latest.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length,
  };
}
