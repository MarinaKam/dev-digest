import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { DeltaText } from "./DeltaText";
import { METRIC_SPECS, metricDelta, type MetricSpec } from "./delta";

export interface CompareMetricsProps {
  older: EvalRunSummary;
  newer: EvalRunSummary;
}

const CELL_STYLE = { padding: "6px 10px", textAlign: "left" } as const;

function ValueCell({ spec, run }: { spec: MetricSpec; run: EvalRunSummary }) {
  const t = useTranslations("eval.metrics");
  const { text, note } = spec.value(run);
  return (
    <td style={CELL_STYLE}>
      {text}
      {note && ` ${t(`cost.${note}`)}`}
    </td>
  );
}

/** Both values and the difference of every metric, older run first (AC-42). */
export function CompareMetrics({ older, newer }: CompareMetricsProps) {
  const t = useTranslations("eval.compare");
  const names = useTranslations("eval.metrics.names");
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr>
          <th scope="col" style={CELL_STYLE}>{t("metric")}</th>
          <th scope="col" style={CELL_STYLE}>{t("older")}</th>
          <th scope="col" style={CELL_STYLE}>{t("newer")}</th>
          <th scope="col" style={CELL_STYLE}>{t("difference")}</th>
        </tr>
      </thead>
      <tbody>
        {METRIC_SPECS.map((spec) => (
          <tr key={spec.key}>
            <th scope="row" style={CELL_STYLE}>{names(spec.key)}</th>
            <ValueCell spec={spec} run={older} />
            <ValueCell spec={spec} run={newer} />
            <td style={CELL_STYLE}>
              <DeltaText delta={metricDelta(spec, older, newer)} unit={spec.unit} direction={spec.direction} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
