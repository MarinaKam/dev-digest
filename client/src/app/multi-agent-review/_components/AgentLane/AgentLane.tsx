"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, LiveLogStream } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { useRunEvents } from "@/lib/hooks/reviews";
import { useRunTrace } from "@/lib/hooks/trace";
import { FindingDetail } from "../FindingDetail";

import { AgentSummary } from "../AgentSummary";
import { s } from "./styles";
import { s as common } from "../styles";

interface LiveLaneProps { runId: string; onReconnect: () => void }
interface StoredLaneProps { runId: string }
interface AgentLaneProps { column: AgentColumn; prId: string; onTrace: () => void; compact?: boolean }

function LiveLane({ runId, onReconnect }: LiveLaneProps) {
  const t = useTranslations("multiAgent");
  const { events, running } = useRunEvents([runId]);
  return <div>
    <LiveLogStream log={events.map((event) => ({ t: event.t, k: event.kind, m: event.msg }))} running={running} height={180} />
    {!running && <p role="status">{t("interrupted")} <Button kind="ghost" onClick={onReconnect}>{t("reconnect")}</Button></p>}
  </div>;
}

function StoredLane({ runId }: StoredLaneProps) {
  const t = useTranslations("multiAgent");
  const trace = useRunTrace(runId);
  if (trace.isPending || trace.isFetching) return <p role="status">{t("traceLoading")}</p>;
  if (trace.isError || !trace.data) return <div>
    <p role={trace.isError ? "alert" : "status"}>{t(trace.isError ? "traceError" : "traceMissing")}</p>
    <Button kind="ghost" onClick={() => { void trace.refetch(); }}>{t("retryTrace")}</Button>
  </div>;
  if (!trace.data.log?.length) return <p role="status">{t("traceEmpty")}</p>;
  return <LiveLogStream log={trace.data.log.map((line) => ({ t: line.t, k: line.kind, m: line.msg }))} running={false} height={140} />;
}

export function AgentLane({ column, prId, onTrace, compact = false }: AgentLaneProps) {
  const t = useTranslations("multiAgent");
  const [subscription, setSubscription] = useState(0);
  const name = column.agent_id ? column.agent_name : t("unavailableAgent");
  return <section style={s.lane}>
    <AgentSummary column={column} onTrace={onTrace} />
    {column.error && <p role="status" style={common.error}>{column.error}</p>}
    <div style={s.log}>
    {column.status === "running" ? <LiveLane key={subscription} runId={column.run_id} onReconnect={() => setSubscription((value) => value + 1)} /> :
      <StoredLane runId={column.run_id} />}
    </div>
    {!compact && column.findings.map((finding) => <FindingDetail key={finding.id} finding={finding} prId={prId} agentName={name} />)}
    {!compact && !column.findings.length && <p style={s.empty}>{t("noFindings")}</p>}
  </section>;
}
