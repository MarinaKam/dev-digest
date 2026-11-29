/* RunTraceDrawer — A5 Run Trace + Live Log drawer (720px). Ported from
   screen_trace.jsx. Tabs: Trace (Configuration / Stats / Prompt assembly /
   Tool calls / Raw output) and Live log (SSE via useRunEvents → LiveLogStream,
   which has client-side Filter-input search). */
"use client";

import { useTranslations } from "next-intl";
import { Button, Drawer, LiveLogStream, Tabs } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { DRAWER_WIDTH, LOG_HEIGHT, RAW_COPIED_MS, TABS } from "./constants";
import { s } from "./styles";
import { TracePanel } from "./_components/TracePanel";
import { useCopyToClipboard } from "./hooks/useCopyToClipboard";
import { useRunTraceData } from "./hooks/useRunTraceData";

export interface RunTraceDrawerProps {
  runId: string;
  /** Title context (agent name / PR number). */
  agentName?: string | null;
  prNumber?: number | null;
  /** Persisted findings of this run (shown in the Findings section). */
  findings?: FindingRecord[];
  /** When true, the drawer defaults to the live log and streams SSE. */
  running?: boolean;
  onClose: () => void;
}

/**
 * Run Trace + Live Log drawer. While `running`, the Live-log tab streams events
 * over SSE (useRunEvents). The Trace tab loads the persisted single-document
 * RunTrace (useRunTrace) once the run completes (or for historical runs).
 */
export function RunTraceDrawer({
  runId,
  agentName,
  prNumber,
  findings = [],
  running = false,
  onClose,
}: RunTraceDrawerProps) {
  const t = useTranslations("runs");
  const { tab, setTab, trace, loading, stillRunning, log } = useRunTraceData(runId, running);
  // Copy the model's raw output (footer button); disabled until the trace loads.
  const raw = useCopyToClipboard(RAW_COPIED_MS);

  const prCtx = prNumber != null ? `${t("drawer.pr", { number: prNumber })} · ` : "";
  const subtitle = `${prCtx}${stillRunning ? t("drawer.running") : t("drawer.completed")}`;

  return (
    <Drawer
      width={DRAWER_WIDTH}
      title={t("drawer.title", { agent: agentName ?? trace?.config.agent ?? t("drawer.run") })}
      subtitle={subtitle}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Button
            kind="secondary"
            size="sm"
            icon={raw.copied ? "Check" : "Copy"}
            onClick={() => trace?.raw_output && raw.copy(trace.raw_output)}
            disabled={!trace?.raw_output}
          >
            {raw.copied ? t("drawer.copied") : t("drawer.copyRawOutput")}
          </Button>
        </div>
      }
    >
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} pad="0" />
      <div style={s.tabBody}>
        {tab === "trace" ? (
          <TracePanel trace={trace} loading={loading} running={stillRunning} findings={findings} />
        ) : (
          <LiveLogStream log={log} running={stillRunning} height={LOG_HEIGHT} />
        )}
      </div>
    </Drawer>
  );
}
