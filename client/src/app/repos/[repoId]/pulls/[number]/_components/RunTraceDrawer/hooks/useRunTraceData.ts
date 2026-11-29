import { useState } from "react";
import type { LogLine } from "@devdigest/ui";
import { useRunTrace } from "@/lib/hooks/trace";
import { useRunEvents } from "@/lib/hooks/reviews";
import { eventsToLog, traceLog } from "../helpers";

/**
 * The data of the trace drawer. While `running`, the Live-log tab streams
 * events over SSE and is open first; the persisted trace loads once the run
 * is (or is no longer) running, and a historical run's log comes from it.
 */
export function useRunTraceData(runId: string, running: boolean) {
  const [tab, setTab] = useState<string>(running ? "log" : "trace");
  const { events, running: liveRunning } = useRunEvents(running ? [runId] : []);
  const stillRunning = running && liveRunning;
  const { data: trace, isLoading } = useRunTrace(runId, !stillRunning);
  const log: LogLine[] = running ? eventsToLog(events) : traceLog(trace);

  return { tab, setTab, trace, loading: isLoading, stillRunning, log };
}
