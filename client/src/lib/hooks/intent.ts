/* hooks/intent.ts — React Query hooks for the PR intent report:
   GET /pulls/:id/intent (computed lazily), POST /pulls/:id/intent/recompute. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrIntentReport } from "@devdigest/shared";
import { api } from "@/lib/api";

export const intentKeys = {
  all: ["intent"] as const,
  pr: (prId: string | null | undefined) => ["intent", prId] as const,
};

export function useIntent(prId: string | null | undefined) {
  return useQuery({
    queryKey: intentKeys.pr(prId),
    queryFn: () => api.get<PrIntentReport>(`/pulls/${prId}/intent`),
    enabled: !!prId,
    // Changes only through Recompute or a run.
    staleTime: Number.POSITIVE_INFINITY,
    // A failed lazy compute must not call the model three times.
    retry: false,
  });
}

/** One model call; the answer replaces the cached report. */
export function useRecomputeIntent(prId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentReport>(`/pulls/${prId}/intent/recompute`),
    onSuccess: (data) => qc.setQueryData(intentKeys.pr(prId), data),
  });
}
