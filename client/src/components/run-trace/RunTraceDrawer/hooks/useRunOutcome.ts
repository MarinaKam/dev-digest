import { usePrRuns } from "@/lib/hooks/reviews";
import { DRAWER_STATUS } from "../constants";
import { type DrawerRunStatus, drawerRunStatus } from "../helpers";

export interface RunOutcome {
  status: DrawerRunStatus;
  /** The run's error text (failed or cancelled run), or null. */
  error: string | null;
}

/**
 * The status and error of one run, read from the PR's run history (the same
 * cached `/pulls/:id/runs` the Agent runs tab loads; it polls while a run is in
 * flight, so the status leaves `running` when the run ends).
 */
export function useRunOutcome(prId: string | null | undefined, runId: string): RunOutcome {
  const { data: runs } = usePrRuns(prId);
  const run = runs?.find((r) => r.run_id === runId);
  const status = drawerRunStatus(run?.status);
  return { status, error: status === DRAWER_STATUS.running ? null : (run?.error ?? null) };
}
