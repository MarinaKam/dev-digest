"use client";
import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useMultiAgentRun, multiAgentUrl } from "@/lib/hooks/multiAgentReview";
import { useQueryParams } from "@/lib/query-params";
import { RunTraceDrawer } from "@/components/run-trace/RunTraceDrawer";
import Link from "next/link";
import { AgentLane } from "../AgentLane";
import { FindingDetail } from "../FindingDetail";
import { DisagreeBlock } from "../DisagreeBlock";

import { ViewToggle } from "../ViewToggle";
import { s, agentTab, findingButton } from "./styles";
import { s as common } from "../styles";

interface ResultsViewProps { prId: string; multiRunId: string | null }

export function ResultsView({ prId, multiRunId }: ResultsViewProps) {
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
  return <div style={s.results}>
    <header style={s.header}>
      <div style={s.heading}>
        <h2 style={common.title}><Link style={s.prLink} href={multiAgentUrl(prId, run.id)}>{t("prNumber", { number: run.pr_number ?? "—" })}</Link></h2>
        <div style={common.row}>
          <Badge icon="Users">{t("agentCount", { count: columns.length })}</Badge>
          <Badge icon="Clock">{t("maxDuration", { value: run.total_duration_ms == null ? t("unknown") : t("durationValue", { value: (run.total_duration_ms / 1000).toFixed(1) }) })}</Badge>
          <Badge mono>{t("totalCost", { value: formatMultiAgentCost(run.total_cost_usd) })}</Badge>
        </div>
      </div>
      <ViewToggle tabs={tabs} onChange={(view) => query.set("view", view)} />
    </header>
    {!columns.length && <EmptyState title={t("empty")} />}
    {!tabs && <div style={s.columns}>
      {columns.map((column) => <AgentLane key={column.run_id} column={column} prId={prId} onTrace={() => openTrace(column.run_id)} />)}
    </div>}
    {tabs && active && <>
      <div role="tablist" aria-label={t("tabs")} style={s.tabs}>
        {columns.map((column) => <button type="button" key={column.run_id} role="tab" aria-selected={column.run_id === active.run_id} style={agentTab(column.run_id === active.run_id)} onClick={() => query.setMany({ agent: column.run_id, finding: null })}>{column.agent_id ? column.agent_name : t("unavailableAgent")}<Badge mono>{column.score ?? t("unknown")}</Badge></button>)}
      </div>
      <AgentLane key={active.run_id} column={active} prId={prId} compact onTrace={() => openTrace(active.run_id)} />
      <div style={s.details}>
        <div style={s.findings}>
          {active.findings.map((item) => <Button key={item.id} kind="ghost" aria-pressed={finding?.id === item.id} style={findingButton(finding?.id === item.id)} onClick={() => query.set("finding", item.id)}>{item.title}</Button>)}
        </div>
        <div style={s.detail}>{finding ? <FindingDetail key={finding.id} finding={finding} prId={prId} agentName={active.agent_name} /> : <EmptyState title={t("noFindings")} />}</div>
      </div>
    </>}
    <DisagreeBlock groups={run.conflicts} onlyConflicts={query.get("conflicts") === "1"} onFilter={(value) => query.set("conflicts", value ? "1" : null)} onFinding={(runId, findingId) => query.setMany({ view: "tabs", agent: runId, finding: findingId })} />
    {trace && <RunTraceDrawer key={trace.run_id} runId={trace.run_id} prId={prId} prNumber={run.pr_number} agentName={trace.agent_name} findings={trace.findings} onClose={() => query.set("trace", null)} />}
  </div>;
}
