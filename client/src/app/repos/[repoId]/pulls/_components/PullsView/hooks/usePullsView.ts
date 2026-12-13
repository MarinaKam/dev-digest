/* usePullsView — everything PullsView shows, as one state to render by `kind`.
   Spec 005, rule 8: the PR-list response alone decides between the banner and
   the list; the repos query adds only a clone problem. */
"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import type { PrMeta, RepoAccessProblem } from "@devdigest/shared";
import { pullsAccessProblem, usePulls } from "@/lib/hooks/pulls";
import { isCloneInFlight, useRefreshRepo, useRepos } from "@/lib/hooks/repos";
import { useQueryParams } from "@/lib/query-params";
import { useRepoNotFound } from "@/lib/repo-context";
import { DEFAULT_STATUS, OPEN_STATUSES, SORT_NEWEST } from "../../../constants";
import { filterPulls } from "../../../helpers";

const STATUS_PARAM = "status";
const SORT_PARAM = "sort";

interface AccessRetry {
  /** Re-enqueue the clone, then read the PR list again (rule 9). */
  retry: () => void;
  /** A retry was sent, or the clone it started still runs. */
  retrying: boolean;
}

export type PullsViewState =
  | { kind: "loading" }
  | { kind: "error"; error: unknown; reload: () => void }
  | ({ kind: "unreachable"; problem: RepoAccessProblem } & AccessRetry)
  | ({
      kind: "list";
      /** Filtered and sorted. */
      pulls: PrMeta[];
      openCount: number;
      needsReviewCount: number;
      /** A clone problem of the repo, shown above a list that is fresh. */
      problem: RepoAccessProblem | null;
    } & AccessRetry);

export interface PullsFilters {
  status: string;
  sort: string;
  query: string;
  onStatus: (status: string) => void;
  onSort: (sort: string) => void;
  onQuery: (query: string) => void;
}

export interface PullsViewModel {
  repoId: string;
  /** `owner/name`, or null until the repos are read. */
  repoFullName: string | null;
  repoNotFound: boolean;
  state: PullsViewState;
  filters: PullsFilters;
  /** The toolbar's Refresh: re-enqueue the clone and read the PR list again. */
  refresh: () => void;
  refreshing: boolean;
}

export function usePullsView(): PullsViewModel {
  const { repoId } = useParams<{ repoId: string }>();
  const params = useQueryParams();
  const repoNotFound = useRepoNotFound(repoId);
  const { data: pulls, isLoading, error, refetch } = usePulls(repoId);
  const { data: repos } = useRepos();
  const refreshRepo = useRefreshRepo();
  // The text filter is typed, not linked to: it stays local to the screen.
  const [query, setQuery] = useState("");

  const repo = repos?.find((r) => r.id === repoId);
  const refresh = () => refreshRepo.mutate(repoId, { onSuccess: () => void refetch() });
  const access: AccessRetry = {
    retry: refresh,
    retrying: refreshRepo.isPending || isCloneInFlight(repo?.clone_status),
  };
  const status = params.get(STATUS_PARAM) ?? DEFAULT_STATUS;
  const sort = params.get(SORT_PARAM) ?? SORT_NEWEST;

  return {
    repoId,
    repoFullName: repo?.full_name ?? null,
    repoNotFound,
    state: viewState(
      { pulls, isLoading, error, reload: () => void refetch(), access, status, sort, query },
      repo?.access_problem,
    ),
    filters: {
      status,
      sort,
      query,
      // Always explicit, so that "all" sticks over the needs-review default.
      onStatus: (next) => params.set(STATUS_PARAM, next),
      onSort: (next) => params.set(SORT_PARAM, next),
      onQuery: setQuery,
    },
    refresh,
    refreshing: refreshRepo.isPending,
  };
}

interface ReadOutcome {
  pulls: PrMeta[] | undefined;
  isLoading: boolean;
  error: unknown;
  reload: () => void;
  access: AccessRetry;
  status: string;
  sort: string;
  query: string;
}

/**
 * The error is checked first: after a refused re-read TanStack Query still
 * holds the last list in `data`, and that list must not be shown.
 */
function viewState(
  read: ReadOutcome,
  repoProblem: RepoAccessProblem | null | undefined,
): PullsViewState {
  // A pr_sync problem on the repo DTO is ignored: the PR-list response says it.
  const cloneProblem = repoProblem?.source === "clone" ? repoProblem : null;
  const refused = pullsAccessProblem(read.error);
  // The repo DTO prefers the more specific code (rule 6), so a clone problem wins.
  if (refused) return { kind: "unreachable", problem: cloneProblem ?? refused, ...read.access };
  if (read.error) return { kind: "error", error: read.error, reload: read.reload };
  if (read.isLoading || !read.pulls) return { kind: "loading" };
  const all = read.pulls;
  return {
    kind: "list",
    pulls: filterPulls(all, { status: read.status, query: read.query, sort: read.sort }),
    openCount: all.filter((pr) => OPEN_STATUSES.has(pr.status)).length,
    needsReviewCount: all.filter((pr) => pr.status === DEFAULT_STATUS).length,
    problem: cloneProblem,
    ...read.access,
  };
}
