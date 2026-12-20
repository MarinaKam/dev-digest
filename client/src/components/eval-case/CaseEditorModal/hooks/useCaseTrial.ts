/* useCaseTrial — one test run of an unsaved case: start it, poll it while it runs, tell its phase.
   The poll belongs to the dialog: it stops when the dialog closes. */
"use client";

import { useState } from "react";
import type { EvalCaseInput, EvalTrialResult } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { useEvalCaseTrial, useStartEvalCaseTrial } from "@/lib/hooks/evals";

export type TrialPhase = "idle" | "running" | "finished" | "lost";

export interface CaseTrial {
  phase: TrialPhase;
  result: EvalTrialResult | null;
  model: string;
  /** The content key the test run was started for. */
  key: string | null;
  /** Id to send with a save; null unless the test run has finished. */
  id: string | null;
  /** The server no longer knows the test run (404), not a failed read. */
  gone: boolean;
  /** Starts a test run; resolves with the refusal, or null when it started. */
  run: (input: EvalCaseInput, key: string) => Promise<unknown>;
  /** Asks the server whether it still holds the result; false turns the phase to `lost`. */
  stillKnown: () => Promise<boolean>;
}

interface PhaseInput {
  starting: boolean;
  started: boolean;
  failed: boolean;
  ended: boolean;
  result: EvalTrialResult | null;
}

function phaseOf({ starting, started, failed, ended, result }: PhaseInput): TrialPhase {
  if (starting) return "running";
  if (!started) return "idle";
  if (failed || (ended && !result)) return "lost";
  return result ? "finished" : "running";
}

export function useCaseTrial(agentId: string): CaseTrial {
  const start = useStartEvalCaseTrial(agentId);
  const [started, setStarted] = useState<{ id: string; key: string } | null>(null);
  const poll = useEvalCaseTrial(started?.id);
  const ended = poll.data?.status === "finished";
  const result = ended ? (poll.data?.result ?? null) : null;
  const phase = phaseOf({ starting: start.isPending, started: !!started, failed: poll.isError, ended, result });

  const run = async (input: EvalCaseInput, key: string) => {
    // The last result stays until the new test run is accepted: a refusal must not lose it.
    try {
      const trial = await start.mutateAsync(input);
      setStarted({ id: trial.id, key });
      return null;
    } catch (err) {
      return err;
    }
  };
  return {
    phase,
    result: phase === "finished" ? result : null,
    model: poll.data?.model ?? "",
    key: started?.key ?? null,
    id: phase === "finished" ? (poll.data?.id ?? null) : null,
    gone: poll.error instanceof ApiError && poll.error.status === 404,
    run,
    stillKnown: async () => !(await poll.refetch()).isError,
  };
}
