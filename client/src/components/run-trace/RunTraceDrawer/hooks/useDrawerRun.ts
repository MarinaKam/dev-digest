import { useEffect, useRef } from "react";
import type { LogLine } from "@devdigest/ui";
import type { RunTrace } from "@devdigest/shared";
import { useRefreshPrRuns, useRunEvents } from "@/lib/hooks/reviews";
import { useRunTrace } from "@/lib/hooks/trace";
import { DRAWER_STATUS, type TraceTab } from "../constants";
import { eventsToLog, traceLog } from "../helpers";
import { type RunOutcome, useRunOutcome } from "./useRunOutcome";

const NO_RUNS: string[] = [];

export interface DrawerRun {
  outcome: RunOutcome;
  /** True while the run's row says `running`: the log streams and no trace exists yet. */
  live: boolean;
  trace: RunTrace | null | undefined;
  traceLoading: boolean;
  retryTrace: () => void;
  /** The streamed lines while live; the persisted log once the trace has one. */
  log: LogLine[];
  /** The tab to open on until the user picks one. */
  defaultTab: TraceTab;
}

/**
 * Everything the run drawer shows for one run. The run's own status decides:
 * while it is running the drawer streams `/runs/:id/events` and does not ask
 * for the trace (it is written when the run ends). When the stream closes the
 * run history is re-read, the status leaves `running`, and the persisted trace
 * is loaded; the streamed lines stay on screen until its log arrives.
 */
export function useDrawerRun(prId: string | null | undefined, runId: string): DrawerRun {
  const outcome = useRunOutcome(prId, runId);
  const live = outcome.status === DRAWER_STATUS.running;
  const { events, running: streaming } = useRunEvents(live ? [runId] : NO_RUNS);
  const { data: trace, isLoading: traceLoading, refetch } = useRunTrace(runId, !live);
  const refreshRuns = useRefreshPrRuns(prId);

  // The stream closes when the run ends; re-read the history then instead of at its next poll.
  const wasStreaming = useRef(false);
  useEffect(() => {
    if (streaming) {
      wasStreaming.current = true;
      return;
    }
    if (!wasStreaming.current) return;
    wasStreaming.current = false;
    refreshRuns();
  }, [streaming, refreshRuns]);

  const persisted = traceLog(trace);
  const log = !live && persisted.length > 0 ? persisted : eventsToLog(events);
  // A drawer that streamed lines stays on the log when the run ends.
  const defaultTab: TraceTab = live || events.length > 0 ? "log" : "trace";

  return { outcome, live, trace, traceLoading, log, defaultTab, retryTrace: () => { void refetch(); } };
}
