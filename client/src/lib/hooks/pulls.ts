/* hooks/pulls.ts — React Query hooks for pull requests:
   GET /repos/:id/pulls, GET /pulls/:id. */
"use client";

import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  PrDetail,
  PrMeta,
  Repo,
  RepoAccessCode,
  RepoAccessProblem,
  RepoAccessSource,
} from "@devdigest/shared";
import { ApiError, api } from "@/lib/api";
import { repoKeys } from "./repos";

export const pullKeys = {
  /** Prefix of every repo's PR list. */
  lists: ["pulls"],
  list: (repoId: string | null | undefined) => ["pulls", repoId],
  detail: (prId: string | number | null | undefined) => ["pull", prId],
} as const;

/** PR list polling while a review is running on any listed PR, and otherwise. */
const PULLS_POLL_ACTIVE_MS = 4_000;
const PULLS_POLL_IDLE_MS = 60_000;
/** Retries of a failed PR-list read, as the app's default for queries. */
const PULLS_READ_RETRIES = 1;

/** The error code of a PR-list read that GitHub refused for this repo (spec 005, rule 8). */
const REPO_ACCESS_ERROR = "repo_access_problem";
// Kept in the client: the web app may import only types from @devdigest/shared.
// Exhaustive records, so a code or source added to the contract fails typecheck here.
const ACCESS_CODES = {
  no_access: true,
  not_found: true,
  auth_failed: true,
  network: true,
  unknown: true,
} as const satisfies Record<RepoAccessCode, true>;
const ACCESS_SOURCES = { clone: true, pr_sync: true } as const satisfies Record<RepoAccessSource, true>;

function isAccessCode(value: unknown): value is RepoAccessCode {
  return typeof value === "string" && Object.hasOwn(ACCESS_CODES, value);
}

function isAccessSource(value: unknown): value is RepoAccessSource {
  return typeof value === "string" && Object.hasOwn(ACCESS_SOURCES, value);
}

/** How often to re-read the PR list: fast while any PR has a review running,
    so its row leaves "Reviewing…" by itself; slow otherwise. */
export function pullsRefetchInterval(
  pulls: readonly { active_runs?: number | null }[] | undefined,
): number {
  const reviewing = (pulls ?? []).some((pr) => (pr.active_runs ?? 0) > 0);
  return reviewing ? PULLS_POLL_ACTIVE_MS : PULLS_POLL_IDLE_MS;
}

/** The access problem a refused PR-list read carries, or null for any other error. */
export function pullsAccessProblem(error: unknown): RepoAccessProblem | null {
  if (!(error instanceof ApiError) || error.code !== REPO_ACCESS_ERROR) return null;
  const details = error.details as Partial<Record<keyof RepoAccessProblem, unknown>> | null | undefined;
  const { code, source, at } = details ?? {};
  if (!isAccessCode(code) || !isAccessSource(source) || typeof at !== "string") return null;
  return { code, source, at };
}

/** A read GitHub refused is not retried: it would be refused again. */
export function retryPullsRead(failureCount: number, error: unknown): boolean {
  return pullsAccessProblem(error) === null && failureCount < PULLS_READ_RETRIES;
}

/**
 * Keep the repo switcher in step with a PR-list read, from inside the read: a
 * refused read writes its problem onto the cached repo; a working read of a repo
 * that showed a problem re-reads the repos, because the server cleared it and
 * may have re-enqueued the clone (spec 005, rules 5 and 12).
 */
function syncRepoAccess(qc: QueryClient, repoId: string, problem: RepoAccessProblem | null): void {
  const cached = qc.getQueryData<Repo[]>(repoKeys.all)?.find((r) => r.id === repoId);
  if (!cached) return;
  if (problem === null) {
    if (cached.access_problem) void qc.invalidateQueries({ queryKey: repoKeys.all });
    return;
  }
  // A clone problem is the more specific one (rule 6); the next repos read decides.
  if (cached.access_problem?.source === "clone") return;
  qc.setQueryData<Repo[]>(repoKeys.all, (repos) =>
    repos?.map((r) => (r.id === repoId ? { ...r, access_problem: problem } : r)),
  );
}

export function usePulls(repoId: string | null | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: pullKeys.list(repoId),
    queryFn: async () => {
      const path = `/repos/${repoId}/pulls`;
      try {
        const pulls = await api.get<PrMeta[]>(path);
        if (repoId) syncRepoAccess(qc, repoId, null);
        return pulls;
      } catch (err) {
        const problem = pullsAccessProblem(err);
        if (repoId && problem) syncRepoAccess(qc, repoId, problem);
        throw err;
      }
    },
    enabled: !!repoId,
    retry: retryPullsRead,
    // Auto-refresh PR statuses: re-sync from GitHub every 60s while the page is
    // open (every 4s while a review is running), and whenever the window
    // regains focus.
    refetchInterval: (query) => pullsRefetchInterval(query.state.data),
    refetchOnWindowFocus: true,
  });
}

export function usePullDetail(prId: string | number | null | undefined) {
  return useQuery({
    queryKey: pullKeys.detail(prId),
    queryFn: () => api.get<PrDetail>(`/pulls/${prId}`),
    enabled: prId != null,
  });
}
