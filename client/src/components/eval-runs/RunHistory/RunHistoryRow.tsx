import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { formatMetric, formatRunCost, hasMetrics, NO_VALUE } from "@/lib/eval-metrics";
import { RunStatus } from "../RunStatus";
import { formatStarted } from "./helpers";

export interface RunHistoryRowProps {
  run: EvalRunSummary;
  selected: boolean;
  onToggle: (id: string) => void;
  onOpen: (id: string) => void;
}

const CELL_STYLE = { padding: "6px 8px", textAlign: "left", verticalAlign: "top" } as const;
const STARTED_STYLE = { ...CELL_STYLE, width: 120, minWidth: 110 } as const;
const MODEL_STYLE = { ...CELL_STYLE, whiteSpace: "nowrap" } as const;
const ERROR_STYLE = { color: "var(--crit)", fontSize: 12, marginTop: 4 } as const;
const LINK_STYLE = { background: "none", border: 0, padding: 0, color: "var(--accent)", cursor: "pointer", textAlign: "left", font: "inherit" } as const;

/** One run: all fields of AC-38. A run without metrics shows "—" for every number. */
export function RunHistoryRow({ run, selected, onToggle, onOpen }: RunHistoryRowProps) {
  const t = useTranslations("eval.history");
  const done = hasMetrics(run);
  const started = formatStarted(run.started_at);
  const cost = formatRunCost(run);
  const costText = cost.note ? `${cost.text === NO_VALUE ? "" : `${cost.text} `}${t(`cost.${cost.note}`)}`.trim() : cost.text;
  const version = (n: number) => t("version", { version: n });

  return (
    <tr>
      <td style={CELL_STYLE}>
        {done && (
          <input
            type="checkbox"
            checked={selected}
            aria-label={t("selectRun", { started })}
            onChange={() => onToggle(run.id)}
          />
        )}
      </td>
      <td style={STARTED_STYLE}>
        <button type="button" style={LINK_STYLE} aria-label={t("open", { started })} onClick={() => onOpen(run.id)}>
          {started}
        </button>
      </td>
      <td style={CELL_STYLE}>
        <RunStatus status={run.status} />
        {run.status === "running" && (
          <div>{t("progress", { finished: run.trials_finished, total: run.trials_total })}</div>
        )}
        {run.status === "failed" && run.error && <div style={ERROR_STYLE}>{run.error}</div>}
      </td>
      <td style={MODEL_STYLE}>{run.model}</td>
      <td style={CELL_STYLE}>{version(run.agent_version)}</td>
      <td style={CELL_STYLE}>{version(run.dataset_version)}</td>
      <td style={CELL_STYLE}>{run.trials}</td>
      <td style={CELL_STYLE}>{formatMetric(run.recall, run.status)}</td>
      <td style={CELL_STYLE}>{formatMetric(run.precision, run.status)}</td>
      <td style={CELL_STYLE}>{formatMetric(run.grounding_pass_rate, run.status)}</td>
      <td style={CELL_STYLE}>{done ? run.invalid_citations : NO_VALUE}</td>
      <td style={CELL_STYLE}>
        {done ? t("casesPassed", { passed: run.cases_passed, total: run.cases_total }) : NO_VALUE}
      </td>
      <td style={CELL_STYLE}>{costText}</td>
    </tr>
  );
}
