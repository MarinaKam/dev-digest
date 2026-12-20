/* EvalsTab — metrics of the latest run that has metrics, the case list, the run history and a link to the dashboard. */
"use client";

import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button } from "@devdigest/ui";
import type { Agent, EvalCase } from "@devdigest/shared";
import { CaseEditorModal, CaseList } from "@/components/eval-case";
import { EvalMetricCards, EvalRunsPanel, RunEvalsButton } from "@/components/eval-runs";
import { useEvalCases, useEvalRuns } from "@/lib/hooks/evals";
import { hasMetrics } from "@/lib/eval-metrics";

type Editing = { kind: "create" } | { kind: "edit"; evalCase: EvalCase } | null;

const STACK = { display: "flex", flexDirection: "column", gap: 20 } as const;

interface ContentProps {
  agent: Agent;
  cases: ReturnType<typeof useEvalCases>;
  runs: ReturnType<typeof useEvalRuns>;
  onEditing: (editing: Editing) => void;
}

function EvalsContent({ agent, cases, runs, onEditing }: ContentProps) {
  const t = useTranslations("agents.evalsTab");
  const latest = runs.data?.find(hasMetrics);
  const loading = cases.isLoading || runs.isLoading;
  if (loading) {
    return (
      <p role="status" aria-busy="true">
        {t("loading")}
      </p>
    );
  }
  if (cases.isError) {
    return (
      <div role="alert">
        <p>{t("error")}</p>
        <Button size="sm" onClick={() => cases.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  return (
    <>
      {latest ? <EvalMetricCards run={latest} /> : <p style={{ fontSize: 13 }}>{t("noMetrics")}</p>}
      <CaseList
        cases={cases.data?.cases ?? []}
        onNew={() => onEditing({ kind: "create" })}
        onEdit={(evalCase) => onEditing({ kind: "edit", evalCase })}
        actions={
          <RunEvalsButton
            agentId={agent.id}
            agentName={agent.name}
            model={agent.model}
            caseCount={cases.data?.cases.length ?? 0}
            running={runs.data?.some((r) => r.status === "running")}
            compact
          />
        }
      />
      <EvalRunsPanel agentId={agent.id} />
    </>
  );
}

export function EvalsTab({ agent }: { agent: Agent }) {
  const t = useTranslations("agents.evalsTab");
  const cases = useEvalCases(agent.id);
  const runs = useEvalRuns(agent.id);
  const [editing, setEditing] = useState<Editing>(null);

  return (
    <div style={STACK}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <h2 style={{ fontSize: 16, margin: 0 }}>{t("title")}</h2>
        {cases.data && <Badge>{t("datasetVersion", { version: cases.data.dataset_version })}</Badge>}
        <Link href={`/eval/${agent.id}`} style={{ marginLeft: "auto", fontSize: 13 }}>
          {t("dashboardLink")} <span aria-hidden="true">→</span>
        </Link>
      </div>
      <EvalsContent agent={agent} cases={cases} runs={runs} onEditing={setEditing} />
      {editing?.kind === "create" && <CaseEditorModal mode="create" agentId={agent.id} onClose={() => setEditing(null)} />}
      {editing?.kind === "edit" && (
        <CaseEditorModal key={editing.evalCase.id} mode="edit" evalCase={editing.evalCase} onClose={() => setEditing(null)} />
      )}
    </div>
  );
}
