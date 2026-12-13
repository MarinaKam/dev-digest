import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatMetric, hasMetrics, NO_VALUE } from "@/lib/eval-metrics";
import { RunStatus } from "@/components/eval-runs";
import { formatStarted } from "@/components/eval-runs/RunHistory/helpers";
import { costText } from "../helpers";

const COLUMNS = [
  "started",
  "status",
  "model",
  "promptVersion",
  "datasetVersion",
  "recall",
  "precision",
  "grounding",
  "invalidCitations",
  "casesPassed",
  "cost",
] as const;

const CELL = { padding: "8px 10px", textAlign: "left", verticalAlign: "top" } as const;

/** The latest runs of all agents (AC-45); the AC-38 fields, without trials. */
export function RecentRuns({ runs }: { runs: readonly EvalRunSummary[] }) {
  const t = useTranslations("eval.history");
  const d = useTranslations("eval.dashboard");
  const version = (n: number) => t("version", { version: n });
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr>
          <th style={CELL}>{d("agent")}</th>
          {COLUMNS.map((c) => (
            <th key={c} style={{ ...CELL, color: "var(--text-secondary)", fontWeight: 500 }}>
              {t(`columns.${c}`)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {runs.map((r) => {
          const ok = hasMetrics(r);
          return (
            <tr key={r.id}>
              <td style={CELL}>{r.agent_name}</td>
              <td style={CELL}>{formatStarted(r.started_at)}</td>
              <td style={CELL}>
                <RunStatus status={r.status} />
              </td>
              <td style={CELL}>{r.model}</td>
              <td style={CELL}>{version(r.agent_version)}</td>
              <td style={CELL}>{version(r.dataset_version)}</td>
              <td style={CELL}>{formatMetric(r.recall, r.status)}</td>
              <td style={CELL}>{formatMetric(r.precision, r.status)}</td>
              <td style={CELL}>{formatMetric(r.grounding_pass_rate, r.status)}</td>
              <td style={CELL}>{ok ? r.invalid_citations : NO_VALUE}</td>
              <td style={CELL}>
                {ok ? t("casesPassed", { passed: r.cases_passed, total: r.cases_total }) : NO_VALUE}
              </td>
              <td style={CELL}>{costText(r, (n) => t(`cost.${n}`))}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
