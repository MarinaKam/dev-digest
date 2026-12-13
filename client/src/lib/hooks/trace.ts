/* hooks/trace.ts — A5 Run Trace. GET /runs/:id/trace returns the ENTIRE
   trace of one run as a single document (config + stats + prompt_assembly +
   tool_calls[] + raw_output + memory_pulled[] + full log). Registered by A2;
   A5 enriches the document it returns. Live events stream via useRunEvents
   (hooks/reviews.ts) — the drawer combines both. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { ApiError, api } from "@/lib/api";
import type { RunTrace } from "@devdigest/shared";

/** A run that died without writing its trace (a reaped run) answers 404: no trace, not an error. */
async function getRunTrace(runId: string): Promise<RunTrace | null> {
  try {
    return await api.get<RunTrace>(`/runs/${runId}/trace`);
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

export function useRunTrace(runId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: ["run-trace", runId],
    queryFn: () => getRunTrace(runId as string),
    enabled: !!runId && enabled,
    retry: false,
  });
}
