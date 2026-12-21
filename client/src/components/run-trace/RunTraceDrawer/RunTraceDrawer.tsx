/* RunTraceDrawer — A5 Run Trace + Live Log drawer (720px). Ported from
   screen_trace.jsx. Tabs: Trace (Configuration / Stats / Prompt assembly /
   Tool calls / Raw output) and Live log (SSE via useRunEvents → LiveLogStream,
   which has client-side Filter-input search). */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer, LiveLogStream, Tabs } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { DRAWER_WIDTH, LOG_HEIGHT, RAW_COPIED_MS, TABS } from "./constants";
import { s } from "./styles";
import { TracePanel } from "./_components/TracePanel";
import { useCopyToClipboard } from "./hooks/useCopyToClipboard";
import { useDrawerRun } from "./hooks/useDrawerRun";

export interface RunTraceDrawerProps {
  runId: string;
  /** The PR the run belongs to; its run history gives the run's status and error. */
  prId?: string | null;
  /** Title context (agent name / PR number). */
  agentName?: string | null;
  prNumber?: number | null;
  /** Persisted findings of this run (shown in the Findings section). */
  findings?: FindingRecord[];
  onClose: () => void;
}

/**
 * Run Trace + Live Log drawer. While the run's row says `running`, the Live-log
 * tab streams its events over SSE; the Trace tab loads the persisted
 * single-document RunTrace once the run has ended (useDrawerRun).
 */
export function RunTraceDrawer({
  runId,
  prId,
  agentName,
  prNumber,
  findings = [],
  onClose,
}: RunTraceDrawerProps) {
  const t = useTranslations("runs");
  const { outcome, live, trace, traceLoading, log, defaultTab, retryTrace } = useDrawerRun(prId, runId);
  // Until the user picks a tab, follow the run: the log while it streams, else the trace.
  const [pickedTab, setTab] = useState<string | null>(null);
  const tab = pickedTab ?? defaultTab;
  // Copy the model's raw output (footer button); disabled until the trace loads.
  const raw = useCopyToClipboard(RAW_COPIED_MS);

  const prCtx = prNumber != null ? `${t("drawer.pr", { number: prNumber })} · ` : "";
  const subtitle = `${prCtx}${t(`drawer.${outcome.status}`)}`;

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
          <>
          {!live && !trace && !traceLoading && <Button kind="ghost" onClick={retryTrace}>{t("drawer.retryTrace")}</Button>}
          <TracePanel
            trace={trace}
            loading={traceLoading}
            live={live}
            error={outcome.error}
            findings={findings}
          />
          </>
        ) : (
          <LiveLogStream log={log} running={live} height={LOG_HEIGHT} />
        )}
      </div>
    </Drawer>
  );
}
