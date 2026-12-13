/* hooks/blast.ts — React Query hooks for the PR blast radius:
   GET /pulls/:id/blast (a precomputed index read, no model call). */
"use client";

import { useCallback } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { api } from "@/lib/api";

type PrId = string | null | undefined;

export const blastKeys = {
  all: ["blast"] as const,
  pull: (prId: PrId) => ["blast", prId] as const,
};

export function useBlastRadius(prId: PrId) {
  return useQuery({
    queryKey: blastKeys.pull(prId),
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}

/** Re-read the PR's blast radius now, e.g. after the repo index finished a re-sync. */
export function useRefreshBlast(prId: PrId) {
  const qc = useQueryClient();
  return useCallback(() => {
    if (prId) qc.invalidateQueries({ queryKey: blastKeys.pull(prId) });
  }, [prId, qc]);
}
