"use client";
import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, LiveLogStream } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { useRunEvents } from "@/lib/hooks/reviews";
import { useRunTrace } from "@/lib/hooks/trace";
import { FindingDetail } from "../FindingDetail";

function LiveLane({ runId, onReconnect }: { runId: string; onReconnect: () => void }) {
  const t = useTranslations("multiAgent");
  const { events, running } = useRunEvents([runId]);
  return <div>
    <LiveLogStream log={events.map((event) => ({ t: event.t, k: event.kind, m: event.msg }))} running={running} height={180} />
    {!running && <p role="status">{t("interrupted")} <Button kind="ghost" onClick={onReconnect}>{t("reconnect")}</Button></p>}
  </div>;
}

function StoredLane({ runId }: { runId: string }) {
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

export function AgentLane({ column, prId, onTrace, compact = false }: { column: AgentColumn; prId: string; onTrace: () => void; compact?: boolean }) {
  const t = useTranslations("multiAgent");
  const [subscription, setSubscription] = useState(0);
  const name = column.agent_id ? column.agent_name : t("unavailableAgent");
  return <section style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", alignContent: "start", gap: 12, minWidth: 0 }}>
    <header><h2>{name}</h2><p aria-live="polite">{t(column.status ?? "unavailable")} · {formatMultiAgentCost(column.cost_usd)}</p>
      <p>{t("score", { value: column.score ?? t("unknown") })} · {column.duration_ms == null ? t("unknown") : `${(column.duration_ms / 1000).toFixed(1)}s`} · {t("findings", { count: column.findings.length })}</p>
      <small>{column.provider} / {column.model}</small><p>{column.summary}</p>
      <Button kind="ghost" onClick={onTrace}>{t("trace")}</Button>
    </header>
    {column.error && <p role="status">{column.error}</p>}
    {column.status === "running" ? <LiveLane key={subscription} runId={column.run_id} onReconnect={() => setSubscription((value) => value + 1)} /> :
      <StoredLane runId={column.run_id} />}
    {!compact && column.findings.map((finding) => <FindingDetail key={finding.id} finding={finding} prId={prId} agentName={name} />)}
    {!compact && !column.findings.length && <p>{t("noFindings")}</p>}
  </section>;
}
