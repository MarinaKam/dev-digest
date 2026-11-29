/* RunTraceDrawer — A5 Run Trace + Live Log drawer (720px). Ported from
   screen_trace.jsx. Tabs: Trace (Configuration / Stats / Prompt assembly /
   Tool calls / Raw output) and Live log (SSE via useRunEvents → LiveLogStream,
   which has client-side Filter-input search). */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, Drawer, LiveLogStream, Tabs } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { DRAWER_WIDTH, LOG_HEIGHT, TABS } from "./constants";
import { s } from "./styles";
import { TraceBody } from "./_components/TraceBody";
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
  const { outcome, live, trace, traceLoading, log, defaultTab } = useDrawerRun(prId, runId);
  // Until the user picks a tab, follow the run: the log while it streams, else the trace.
  const [pickedTab, setTab] = useState<string | null>(null);
  const tab = pickedTab ?? defaultTab;

  // Copy the model's raw output to the clipboard (footer button), with a brief
  // visual confirmation. Disabled until the trace (and its raw output) loads.
  const [rawCopied, setRawCopied] = useState(false);
  const copyRaw = () => {
    if (!trace?.raw_output) return;
    void navigator.clipboard?.writeText(trace.raw_output);
    setRawCopied(true);
    setTimeout(() => setRawCopied(false), 1500);
  };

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
            icon={rawCopied ? "Check" : "Copy"}
            onClick={copyRaw}
            disabled={!trace?.raw_output}
          >
            {rawCopied ? t("drawer.copied") : t("drawer.copyRawOutput")}
          </Button>
        </div>
      }
    >
      <Tabs tabs={[...TABS]} value={tab} onChange={setTab} pad="0" />
      <div style={s.tabBody}>
        {tab === "trace" ? (
          live ? (
            <div style={s.emptyNote}>{t("drawer.tracePending")}</div>
          ) : traceLoading && !trace ? (
            <div style={s.emptyNote}>{t("drawer.loadingTrace")}</div>
          ) : trace ? (
            <TraceBody trace={trace} findings={findings} />
          ) : (
            <div style={s.emptyNote}>{outcome.error ?? t("drawer.noTrace")}</div>
          )
        ) : (
          <LiveLogStream log={log} running={live} height={LOG_HEIGHT} />
        )}
      </div>
    </Drawer>
  );
}
