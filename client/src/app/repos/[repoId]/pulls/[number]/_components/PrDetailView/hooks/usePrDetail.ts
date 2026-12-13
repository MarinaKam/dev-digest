import { useParams } from "next/navigation";
import type { ReviewRecord } from "@devdigest/shared";
import { usePullDetail, usePulls } from "@/lib/hooks/pulls";
import { useLiveRuns, usePrReviews } from "@/lib/hooks/reviews";
import { useQueryParams } from "@/lib/query-params";
import { useActiveRepo, useRepoNotFound } from "@/lib/repo-context";
import { DEFAULT_TAB, TAB_PARAM, TRACE_PARAM } from "../constants";

const NO_REVIEWS: ReviewRecord[] = [];

/**
 * Everything the PR page shows, from the route (`:repoId`, `:number`) and the
 * URL query (`?tab`, `?trace`): the PR, its reviews, the runs in flight, and
 * the tab and trace setters.
 */
export function usePrDetail() {
  const { repoId, number } = useParams<{ repoId: string; number: string }>();
  const query = useQueryParams();
  const { activeRepo } = useActiveRepo();
  const repoNotFound = useRepoNotFound(repoId);
  // The route is keyed by PR number, but every PR API is keyed by the row's
  // uuid — resolve number → uuid via the (cached) pulls list before fetching.
  const { data: pulls, isLoading: pullsLoading } = usePulls(repoId);
  const prId = pulls?.find((p) => p.number === Number(number))?.id ?? null;
  const { data: pr, isLoading: detailLoading, isError, error, refetch } = usePullDetail(prId);
  const { data: reviews = NO_REVIEWS } = usePrReviews(prId);
  // Live run tracking is SERVER-SOURCED (agent_runs status='running'): survives
  // navigation AND reload, and self-clears via polling when runs finish.
  const { liveRunIds, refresh: refreshLiveRuns } = useLiveRuns(prId);

  const traceRunId = query.get(TRACE_PARAM);
  const tracedReview = traceRunId ? reviews.find((r) => r.run_id === traceRunId) : undefined;

  return {
    repoId,
    number,
    repoNotFound,
    loading: pullsLoading || (prId != null && detailLoading),
    loadFailed: isError,
    error,
    retry: () => refetch(),
    pr,
    prId,
    // The real "owner/repo" (null until the repo is loaded), for github.com deep-links.
    repoFullName: activeRepo?.full_name ?? null,
    findingsCount: reviews.reduce((total, review) => total + review.findings.length, 0),
    liveRunIds,
    refreshLiveRuns,
    tab: query.get(TAB_PARAM) ?? DEFAULT_TAB,
    setTab: (next: string) => query.set(TAB_PARAM, next),
    traceRunId,
    tracedReview,
    openTrace: (runId: string) => query.set(TRACE_PARAM, runId),
    closeTrace: () => query.set(TRACE_PARAM, null),
  };
}
