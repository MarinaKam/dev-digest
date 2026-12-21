"use client";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { CiExport, CiExportInputBody, CiInstallation } from "@devdigest/shared";
import { api } from "@/lib/api";

export const ciKeys = {
  all: ["ci"] as const,
  installations: (agentId?: string) => ["ci", "installations", agentId] as const,
};
export function useCiInstallations(agentId?: string) {
  return useQuery({ queryKey: ciKeys.installations(agentId), queryFn: () => api.get<CiInstallation[]>(agentId ? `/agents/${agentId}/ci` : "/ci/installations") });
}
export function useExportCi(agentId: string) {
  const cache = useQueryClient();
  return useMutation({
    mutationFn: (input: CiExportInputBody) => api.post<CiExport>(`/agents/${agentId}/export-ci`, input),
    onSuccess: (result) => { if (result.installation) cache.invalidateQueries({ queryKey: ciKeys.all }); },
  });
}
