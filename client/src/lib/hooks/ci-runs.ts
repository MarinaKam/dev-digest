"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CiRun, CiRefreshResult } from "@devdigest/shared";
import { api } from "@/lib/api";
import { ciKeys } from "./ci";

const runKey = ["ci", "runs"] as const;
export function useCiRuns() {
  return useQuery({ queryKey: runKey, queryFn: () => api.get<CiRun[]>("/ci/runs") });
}
export function useRefreshCi() {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (installationId: string) => api.post<CiRefreshResult>("/ci/refresh", { installation_id: installationId }),
    onSuccess: () => cache.invalidateQueries({ queryKey: ciKeys.all }),
  });
}
