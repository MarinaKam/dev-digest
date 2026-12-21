"use client";
import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useMultiAgentRun, multiAgentUrl } from "@/lib/hooks/multiAgentReview";
import { useQueryParams } from "@/lib/query-params";
import { RunTraceDrawer } from "@/components/run-trace/RunTraceDrawer";
import Link from "next/link";
import { AgentLane } from "../AgentLane";
import { FindingDetail } from "../FindingDetail";
import { DisagreeBlock } from "../DisagreeBlock";

export function ResultsView({ prId, multiRunId }: { prId: string; multiRunId: string | null }) {
  const t = useTranslations("multiAgent");
  const query = useQueryParams();
  const result = useMultiAgentRun(prId, multiRunId);
  if (result.isPending) return <Skeleton height={240} />;
  if (result.isError) return <ErrorState title={t("error")} onRetry={() => { void result.refetch(); }} />;
  const run = result.data;
  const columns = run.columns;
  const active = columns.find((column) => column.run_id === query.get("agent")) ?? columns[0];
  const trace = columns.find((column) => column.run_id === query.get("trace"));
  const finding = active?.findings.find((item) => item.id === query.get("finding")) ?? active?.findings[0];
  const tabs = query.get("view") === "tabs";
  const openTrace = (runId: string) => query.set("trace", runId);
  return <div style={{ minWidth: 0 }}>
    <h2><Link href={multiAgentUrl(prId, run.id)}>{t("prNumber", { number: run.pr_number ?? "—" })}</Link></h2>
    <p>{t("agentCount", { count: columns.length })}</p>
    <p>{t("maxDuration", { value: run.total_duration_ms == null ? t("unknown") : `${(run.total_duration_ms / 1000).toFixed(1)}s` })} · {t("totalCost", { value: formatMultiAgentCost(run.total_cost_usd) })}</p>
    <div style={{ display: "flex", gap: 8, marginBottom: 20 }}>
      <Button kind={tabs ? "ghost" : "primary"} aria-pressed={!tabs} onClick={() => query.set("view", "columns")}>{t("columns")}</Button>
      <Button kind={tabs ? "primary" : "ghost"} aria-pressed={tabs} onClick={() => query.set("view", "tabs")}>{t("tabs")}</Button>
    </div>
    {!columns.length && <EmptyState title={t("empty")} />}
    {!tabs && <div style={{ display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(280px, 1fr)", gap: 16, overflowX: "auto", maxWidth: "100%" }}>
      {columns.map((column) => <AgentLane key={column.run_id} column={column} prId={prId} onTrace={() => openTrace(column.run_id)} />)}
    </div>}
    {tabs && active && <>
      <div role="tablist" aria-label={t("tabs")} style={{ display: "flex", overflowX: "auto", gap: 8, marginBottom: 16 }}>
        {columns.map((column) => <Button key={column.run_id} role="tab" aria-selected={column.run_id === active.run_id} kind={column.run_id === active.run_id ? "primary" : "ghost"} onClick={() => query.setMany({ agent: column.run_id, finding: null })}>{column.agent_id ? column.agent_name : t("unavailableAgent")} · {column.score ?? t("unknown")}</Button>)}
      </div>
      <AgentLane key={active.run_id} column={active} prId={prId} compact onTrace={() => openTrace(active.run_id)} />
      <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: 16 }}>
        <div style={{ flex: "1 1 240px", minWidth: 0, display: "grid", alignContent: "start", gap: 8 }}>
          {active.findings.map((item) => <Button key={item.id} kind={finding?.id === item.id ? "secondary" : "ghost"} onClick={() => query.set("finding", item.id)}>{item.title}</Button>)}
        </div>
        <div style={{ flex: "2 1 300px", minWidth: 0 }}>{finding ? <FindingDetail key={finding.id} finding={finding} prId={prId} agentName={active.agent_name} /> : <EmptyState title={t("noFindings")} />}</div>
      </div>
    </>}
    <DisagreeBlock groups={run.conflicts} onlyConflicts={query.get("conflicts") === "1"} onFilter={(value) => query.set("conflicts", value ? "1" : null)} onFinding={(runId, findingId) => query.setMany({ view: "tabs", agent: runId, finding: findingId })} />
    {trace && <RunTraceDrawer key={trace.run_id} runId={trace.run_id} prId={prId} prNumber={run.pr_number} agentName={trace.agent_name} findings={trace.findings} onClose={() => query.set("trace", null)} />}
  </div>;
}
