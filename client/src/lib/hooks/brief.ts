/* hooks/brief.ts — React Query hooks for the PR Why + Risk Brief:
   GET /pulls/:id/brief (never calls the model), POST /pulls/:id/brief (synchronous generation). */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { BriefView } from "@devdigest/shared";
import { api } from "@/lib/api";
import { pullKeys } from "./pulls";
import { reviewKeys } from "./reviews";

export const briefKeys = {
  view: (prId: string | null | undefined) => ["brief", prId],
} as const;

/** How often the view is polled while the server says a generation is running. */
export const BRIEF_POLL_MS = 2_000;

/** Poll only while the server says a generation is running (also after a reload mid-run). */
export function briefPollInterval(view: BriefView | undefined): number | false {
  return view?.status === "generating" ? BRIEF_POLL_MS : false;
}

export function useBrief(prId: string | null | undefined) {
  return useQuery({
    queryKey: briefKeys.view(prId),
    queryFn: () => api.get<BriefView>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    retry: false,
    refetchInterval: (query) => briefPollInterval(query.state.data),
  });
}

/**
 * Generate (or refresh) the brief. The view shows `generating` at once and keeps
 * the stored brief; the response replaces it. On a failure the view is read again
 * so `last_error` (and the previous brief) come from the server.
 */
export function useGenerateBrief(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<BriefView>(`/pulls/${prId}/brief`),
    onMutate: async () => {
      const key = briefKeys.view(prId);
      await qc.cancelQueries({ queryKey: key });
      qc.setQueryData<BriefView>(key, (view) => ({
        brief: view?.brief ?? null,
        stale: view?.stale ?? false,
        current_head_sha: view?.current_head_sha ?? "",
        last_error: null,
        status: "generating",
      }));
    },
    onSuccess: (view) => {
      qc.setQueryData<BriefView>(briefKeys.view(prId), view);
      // The server re-read the PR's files from GitHub: drop the cached detail and diff views.
      qc.invalidateQueries({ queryKey: pullKeys.detail(prId) });
      qc.invalidateQueries({ queryKey: reviewKeys.smartDiff(prId) });
    },
    onError: () => qc.invalidateQueries({ queryKey: briefKeys.view(prId) }),
    // The block words the error itself.
    meta: { toastErrors: false },
  });
}
