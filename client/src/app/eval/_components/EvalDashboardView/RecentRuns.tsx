import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatMetric, hasMetrics, NO_VALUE } from "@/lib/eval-metrics";
import { RunStatus, formatStarted } from "@/components/eval-runs";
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

const CELL = { padding: "6px 8px", textAlign: "left", verticalAlign: "top" } as const;
const HEAD = { ...CELL, verticalAlign: "bottom", color: "var(--text-secondary)", fontWeight: 500 } as const;
const STARTED = { ...CELL, width: 120, minWidth: 110 } as const;
const MODEL = { ...CELL, whiteSpace: "nowrap", color: "var(--text-muted)" } as const;


/** The latest runs of all agents (AC-45); the AC-38 fields, without trials. */
export function RecentRuns({ runs }: { runs: readonly EvalRunSummary[] }) {
  const t = useTranslations("eval.history");
  const d = useTranslations("eval.dashboard");
  const version = (n: number) => t("version", { version: n });
  return (
    <div style={{ overflowX: "auto", maxWidth: "100%" }}>
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr>
          <th scope="col" style={HEAD}>{d("agent")}</th>
          {COLUMNS.map((c) => (
            <th key={c} scope="col" style={HEAD}>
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
              <td style={{ ...CELL, fontWeight: 600 }}>{r.agent_name}</td>
              <td style={{ ...STARTED, color: "var(--text-secondary)" }}>{formatStarted(r.started_at)}</td>
              <td style={CELL}>
                <RunStatus status={r.status} />
              </td>
              <td className="mono" style={MODEL}>{r.model}</td>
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
    </div>
  );
}
