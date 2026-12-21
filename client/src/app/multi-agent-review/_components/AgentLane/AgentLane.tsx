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

export function AgentLane({ column, prId, onTrace, compact = false }: { column: AgentColumn; prId: string; onTrace: () => void; compact?: boolean }) {
  const t = useTranslations("multiAgent");
  const [subscription, setSubscription] = useState(0);
  const trace = useRunTrace(column.run_id, column.status !== "running");
  const name = column.agent_id ? column.agent_name : t("unavailableAgent");
  return <section style={{ border: "1px solid var(--border)", borderRadius: 12, padding: 16, display: "grid", alignContent: "start", gap: 12, minWidth: 0 }}>
    <header><h2>{name}</h2><p aria-live="polite">{t(column.status ?? "unavailable")} · {formatMultiAgentCost(column.cost_usd)}</p>
      <small>{column.provider} / {column.model}</small><p>{column.summary}</p>
      <Button kind="ghost" onClick={onTrace}>{t("trace")}</Button>
    </header>
    {column.error && <p role="status">{column.error}</p>}
    {column.status === "running" ? <LiveLane key={subscription} runId={column.run_id} onReconnect={() => setSubscription((value) => value + 1)} /> :
      <LiveLogStream log={(trace.data?.log ?? []).map((line) => ({ t: line.t, k: line.kind, m: line.msg }))} running={false} height={140} />}
    {!compact && column.findings.map((finding) => <FindingDetail key={finding.id} finding={finding} prId={prId} agentName={name} />)}
    {!compact && !column.findings.length && <p>{t("noFindings")}</p>}
  </section>;
}
