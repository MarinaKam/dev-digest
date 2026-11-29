/* hooks/repos.ts — React Query hooks for repositories:
   GET/POST /repos, POST /repos/:id/refresh, DELETE /repos/:id. */
"use client";

import React from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Repo, RepoAccessProblem, RepoCloneStatus } from "@devdigest/shared";
import { api } from "@/lib/api";
import { pullKeys, usePulls } from "./pulls";

export const repoKeys = {
  all: ["repos"],
} as const;

/** How often to re-read the repos while a clone is queued or running (spec 005, rule 9). */
const REPOS_POLL_CLONING_MS = 3_000;
const CLONE_IN_FLIGHT: ReadonlySet<string> = new Set<RepoCloneStatus>(["pending", "cloning"]);

/** Re-read the repo list while any clone is in flight, so its outcome shows by itself. */
export function reposRefetchInterval(
  repos: readonly { clone_status?: string | null }[] | undefined,
): number | false {
  const cloning = (repos ?? []).some((r) => CLONE_IN_FLIGHT.has(r.clone_status ?? ""));
  return cloning ? REPOS_POLL_CLONING_MS : false;
}

export function useRepos() {
  return useQuery({
    queryKey: repoKeys.all,
    queryFn: () => api.get<Repo[]>("/repos"),
    refetchInterval: (query) => reposRefetchInterval(query.state.data),
  });
}

export interface RepoAccess {
  /** Why GitHub cannot be reached for the repo, or null when it can. */
  problem: RepoAccessProblem | null;
  cloneStatus: RepoCloneStatus | null;
  /** Re-enqueue the clone (`POST /repos/:id/refresh`). */
  retry: () => void;
  /** A retry was sent, or the clone it started is still in flight. */
  retrying: boolean;
}

/**
 * The access state of one repo (spec 005). Every PR-list read records or clears
 * the repo's sync problem on the server, so the repo list is read again after
 * each one; the PR list query itself is shared with the page, no extra request.
 */
export function useRepoAccess(repoId: string | null | undefined): RepoAccess {
  const qc = useQueryClient();
  const { data: repos } = useRepos();
  const { dataUpdatedAt } = usePulls(repoId);
  const refresh = useRefreshRepo();

  React.useEffect(() => {
    if (dataUpdatedAt > 0) qc.invalidateQueries({ queryKey: repoKeys.all });
  }, [dataUpdatedAt, qc]);

  const repo = repos?.find((r) => r.id === repoId);
  const cloneStatus = repo?.clone_status ?? null;
  return {
    problem: repo?.access_problem ?? null,
    cloneStatus,
    retry: () => {
      if (repoId) refresh.mutate(repoId);
    },
    retrying: refresh.isPending || CLONE_IN_FLIGHT.has(cloneStatus ?? ""),
  };
}

export function useAddRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (url: string) => api.post<Repo>("/repos", { url }),
    onSuccess: () => qc.invalidateQueries({ queryKey: repoKeys.all }),
  });
}

export function useRefreshRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.post<{ status: "refreshing" }>(`/repos/${repoId}/refresh`),
    onSuccess: (_d, repoId) => {
      qc.invalidateQueries({ queryKey: repoKeys.all });
      qc.invalidateQueries({ queryKey: pullKeys.list(repoId) });
    },
  });
}

export function useDeleteRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.del<{ deleted: string }>(`/repos/${repoId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: repoKeys.all }),
  });
}
