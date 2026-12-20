import { useTranslations } from "next-intl";
import type { EvalDashboardAgent } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { EvalMetricCards, EvalRunsPanel, RunEvalsButton } from "@/components/eval-runs";
import { useEvalCases, useEvalRuns } from "@/lib/hooks/evals";
import { latestAndPrevious, trendRuns } from "../helpers";
import { TrendChart } from "./TrendChart";

type RunsQuery = ReturnType<typeof useEvalRuns>;

function TrendArea({ runs, trend }: { runs: RunsQuery; trend: ReturnType<typeof trendRuns> }) {
  const t = useTranslations("eval.dashboard");
  if (runs.isError) {
    return (
      <div role="alert">
        <p>{t("runsError")}</p>
        <Button size="sm" onClick={() => runs.refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  }
  if (trend.length === 0) return <p>{t("trend.empty")}</p>;
  return <TrendChart runs={trend} />;
}

/** Latest metrics with the change, the trend and the runs panel of one agent. */
export function AgentBody({ agent }: { agent: EvalDashboardAgent }) {
  const t = useTranslations("eval.dashboard");
  const runs = useEvalRuns(agent.id);
  const cases = useEvalCases(agent.id);
  const list = runs.data ?? [];
  const { latest, previous } = latestAndPrevious(list);
  const trend = trendRuns(list);

  return (
    <>
      {latest ? <EvalMetricCards run={latest} previous={previous} /> : <p>{t("noMetrics")}</p>}
      <TrendArea runs={runs} trend={trend} />
      <div>
        <RunEvalsButton
          agentId={agent.id}
          agentName={agent.name}
          model={agent.model}
          caseCount={cases.data?.cases.length ?? 0}
          running={list.some((r) => r.status === "running")}
        />
      </div>
      <EvalRunsPanel agentId={agent.id} />
    </>
  );
}
