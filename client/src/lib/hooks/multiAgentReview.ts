"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import type { MultiAgentRun, MultiAgentRunLatest, MultiAgentRunTriggerResult, MultiAgentEstimates } from "@devdigest/shared";
import { api } from "@/lib/api";
import { multiAgentEstimate } from "@/lib/utils/multiAgentEstimate";
import { useAgents } from "./agents";
import { runStateQueryKeys } from "./reviews";

export const multiAgentKeys = {
  all: ["multi-agent"],
  result: (prId: string, id: string | null) => ["multi-agent", "result", prId, id],
  latest: (prId?: string) => ["multi-agent", "latest", prId ?? null],
  estimates: ["multi-agent", "estimates"],
} as const;

export function multiAgentUrl(prId: string, id: string) {
  return `/multi-agent-review/${encodeURIComponent(prId)}?multi_run_id=${encodeURIComponent(id)}`;
}

export function useMultiAgentRun(prId: string, id: string | null) {
  return useQuery({
    queryKey: multiAgentKeys.result(prId, id),
    queryFn: () => api.get<MultiAgentRun>(`/pulls/${prId}/multi-agent${id ? `?multi_run_id=${encodeURIComponent(id)}` : ""}`),
    refetchInterval: (query) => query.state.data?.columns.some((column) => column.status === "running") ? 4_000 : false,
  });
}

export function useLatestMultiAgentRun(prId?: string) {
  return useQuery({ queryKey: multiAgentKeys.latest(prId),
    queryFn: () => api.get<MultiAgentRunLatest>(prId ? `/pulls/${prId}/multi-agent/latest` : "/multi-agent/latest"),
  });
}

export function useMultiAgentEstimates() {
  return useQuery({ queryKey: multiAgentKeys.estimates, queryFn: () => api.get<MultiAgentEstimates>("/multi-agent/estimates") });
}

function useLaunchMultiAgentRun() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ prId, ids }: { prId: string; ids: string[] }) => api.post<MultiAgentRunTriggerResult>(`/pulls/${prId}/multi-agent-run`, { agent_ids: ids }),
    retry: false,
    onSuccess: (_result, { prId }) => {
      for (const queryKey of [...runStateQueryKeys(prId), multiAgentKeys.all]) void qc.invalidateQueries({ queryKey });
    },
  });
}

/** Shared selection and submission behavior for both entry points. No persisted checkbox state. */
export function useMultiAgentSelection(prId: string | null, onStarted?: () => void) {
  const agentsQuery = useAgents();
  const estimatesQuery = useMultiAgentEstimates();
  const launch = useLaunchMultiAgentRun();
  const router = useRouter();
  const submitting = useRef(false);
  const [selection, setSelection] = useState<string[] | null>(null);
  const agents = (agentsQuery.data ?? []).filter((agent) => agent.enabled);
  const ids = (selection ?? agents.map((agent) => agent.id)).filter((id) => agents.some((agent) => agent.id === id));
  const estimates = estimatesQuery.data?.agents ?? [];
  const toggle = (id: string) => setSelection(ids.includes(id) ? ids.filter((selected) => selected !== id) : [...ids, id]);
  const submit = async () => {
    if (!prId || !ids.length || submitting.current) return;
    submitting.current = true;
    try {
      const result = await launch.mutateAsync({ prId, ids });
      onStarted?.();
      router.push(multiAgentUrl(result.pr_id, result.id));
    } catch { /* Mutation state displays the failure without repeating paid work. */ }
    finally { submitting.current = false; }
  };
  return { agents, ids, estimates, estimate: multiAgentEstimate(ids, estimates), toggle, submit,
    pending: launch.isPending, launchError: launch.isError,
    loading: agentsQuery.isLoading || estimatesQuery.isLoading,
    error: agentsQuery.isError || estimatesQuery.isError,
    retry: () => { void agentsQuery.refetch(); void estimatesQuery.refetch(); },
  };
}
