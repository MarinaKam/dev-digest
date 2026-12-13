/* hooks/repos.ts — React Query hooks for repositories:
   GET/POST /repos, POST /repos/:id/refresh, DELETE /repos/:id. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { Repo, RepoCloneStatus } from "@devdigest/shared";
import { api } from "@/lib/api";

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

/** A clone of the repo is queued or running (spec 005, rule 9). */
export function isCloneInFlight(status: RepoCloneStatus | null | undefined): boolean {
  return CLONE_IN_FLIGHT.has(status ?? "");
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
    // The caller re-reads the PR list: this file must not import ./pulls, which imports it.
    onSuccess: () => qc.invalidateQueries({ queryKey: repoKeys.all }),
  });
}

export function useDeleteRepo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (repoId: string) => api.del<{ deleted: string }>(`/repos/${repoId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: repoKeys.all }),
  });
}
