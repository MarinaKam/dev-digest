/* hooks/evals.ts — React Query hooks for the Eval Pipeline (eleven routes). Opening a screen sends GETs only. */
"use client";

import { useEffect, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseList,
  EvalCaseTrial,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
  SaveEvalCaseInput,
  StartEvalRunInput,
} from "@devdigest/shared";
import { ApiError, api } from "@/lib/api";

type Id = string | null | undefined;

export const evalKeys = {
  all: ["eval"],
  casesAll: ["eval", "cases"],
  cases: (agentId: Id) => ["eval", "cases", agentId],
  runsAll: ["eval", "runs"],
  runs: (agentId: Id) => ["eval", "runs", agentId],
  run: (runId: Id) => ["eval", "run", runId],
  caseTrial: (trialId: Id) => ["eval", "case-trial", trialId],
  dashboard: ["eval", "dashboard"],
  draft: (findingId: Id) => ["eval", "draft", findingId],
} as const;

/** How often run lists are polled while a run is running. */
export const EVAL_POLL_MS = 2_000;

/** Poll only while a run is `running`, never otherwise. */
export function evalRunsPollInterval(runs: Pick<EvalRunSummary, "status">[] | undefined): number | false {
  return runs?.some((r) => r.status === "running") ? EVAL_POLL_MS : false;
}

/** True when the list had a running run before and has none now: refetch the rest once. */
export function runsJustEnded(hadRunning: boolean, runs: Pick<EvalRunSummary, "status">[] | undefined): boolean {
  return hadRunning && !!runs && !runs.some((r) => r.status === "running");
}

export function useEvalCaseDraft(findingId: Id, enabled = true) {
  return useQuery({
    queryKey: evalKeys.draft(findingId),
    queryFn: () => api.get<EvalCaseDraft>(`/findings/${findingId}/eval-case-draft`),
    enabled: !!findingId && enabled,
    retry: false,
  });
}

export function useEvalCases(agentId: Id) {
  return useQuery({
    queryKey: evalKeys.cases(agentId),
    queryFn: () => api.get<EvalCaseList>(`/agents/${agentId}/eval-cases`),
    enabled: !!agentId,
  });
}

/** Run history; polls while a run runs and refetches cases, detail and dashboard once when it ends. */
export function useEvalRuns(agentId: Id) {
  const qc = useQueryClient();
  const hadRunning = useRef(false);
  const query = useQuery({
    queryKey: evalKeys.runs(agentId),
    queryFn: () => api.get<EvalRunSummary[]>(`/agents/${agentId}/eval-runs`),
    enabled: !!agentId,
    refetchInterval: (q) => evalRunsPollInterval(q.state.data),
  });
  const runs = query.data;
  useEffect(() => {
    if (!runs) return;
    if (runsJustEnded(hadRunning.current, runs)) {
      for (const key of [evalKeys.cases(agentId), evalKeys.runs(agentId), ["eval", "run"], evalKeys.dashboard]) {
        qc.invalidateQueries({ queryKey: key });
      }
    }
    hadRunning.current = runs.some((r) => r.status === "running");
  }, [runs, agentId, qc]);
  return query;
}

export function useEvalRun(runId: Id) {
  return useQuery({
    queryKey: evalKeys.run(runId),
    queryFn: () => api.get<EvalRunDetail>(`/eval/runs/${runId}`),
    enabled: !!runId,
    refetchInterval: (q) => (q.state.data?.status === "running" ? EVAL_POLL_MS : false),
  });
}

export function useEvalDashboard() {
  return useQuery({
    queryKey: evalKeys.dashboard,
    queryFn: () => api.get<EvalDashboard>("/eval/dashboard"),
    refetchInterval: (q) => evalRunsPollInterval(q.state.data?.recent_runs),
  });
}

function useInvalidateCases() {
  const qc = useQueryClient();
  return () => {
    qc.invalidateQueries({ queryKey: evalKeys.casesAll });
    qc.invalidateQueries({ queryKey: evalKeys.dashboard });
  };
}

/** The dialogs word case errors (name taken, invalid field) themselves: no global toast. */
export function useCreateEvalCase(agentId: Id) {
  const invalidate = useInvalidateCases();
  return useMutation({
    mutationFn: (input: SaveEvalCaseInput) => api.post(`/agents/${agentId}/eval-cases`, input),
    onSuccess: invalidate,
    meta: { toastErrors: false },
  });
}

export function useUpdateEvalCase() {
  const invalidate = useInvalidateCases();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: SaveEvalCaseInput }) => api.put(`/eval/cases/${id}`, input),
    onSuccess: invalidate,
    meta: { toastErrors: false },
  });
}

export function useDeleteEvalCase() {
  const invalidate = useInvalidateCases();
  return useMutation({
    mutationFn: (id: string) => api.del(`/eval/cases/${id}`),
    onSuccess: invalidate,
    meta: { toastErrors: false },
  });
}

/** Starts a run; the summary comes back at once and the run list begins to poll. The dialog words every error itself: no global toast. */
export function useStartEvalRun(agentId: Id) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartEvalRunInput) => api.post<EvalRunSummary>(`/agents/${agentId}/eval-runs`, input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: evalKeys.runs(agentId) });
      qc.invalidateQueries({ queryKey: evalKeys.dashboard });
    },
    meta: { toastErrors: false },
  });
}

/** Starts the test run of one unsaved case; it stores nothing. The dialog words every error itself: no global toast. */
export function useStartEvalCaseTrial(agentId: Id) {
  return useMutation({
    mutationFn: (input: EvalCaseInput) => api.post<EvalCaseTrial>(`/agents/${agentId}/eval-case-trials`, input),
    meta: { toastErrors: false },
  });
}

/** State of a test run; polls only while it is `running` and stops on an error (a 404 means it is lost). */
export function useEvalCaseTrial(trialId: Id) {
  return useQuery({
    queryKey: evalKeys.caseTrial(trialId),
    queryFn: () => api.get<EvalCaseTrial>(`/eval/case-trials/${trialId}`),
    enabled: !!trialId,
    // One failed read must not lose a paid result; a 404 is final.
    retry: (failures, error) => failures < 3 && !(error instanceof ApiError && error.status === 404),
    refetchInterval: (q) => (q.state.status !== "error" && q.state.data?.status === "running" ? EVAL_POLL_MS : false),
  });
}
