import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { MetricCard } from "@devdigest/ui";
import { changeBlocker } from "@/lib/eval-metrics";
import { DeltaText } from "../CompareRunsModal/DeltaText";
import { METRIC_SPECS, metricDelta } from "../CompareRunsModal/delta";

export interface EvalMetricCardsProps {
  run: EvalRunSummary;
  /**
   * undefined: no change line at all (the Evals tab).
   * null or a run: the change line, or the reason it is not shown (dashboard).
   */
  previous?: EvalRunSummary | null;
}

const ROW_STYLE = { display: "flex", gap: 12, flexWrap: "wrap" } as const;
const CELL_STYLE = { flex: "1 1 150px", minWidth: 150 } as const;
const CHANGE_STYLE = { minHeight: 20, padding: "4px 2px 0", fontSize: 13 } as const;

/** Metric tiles of one run; the change line is a slot under each tile, filled only when a comparable previous run is given. */
export function EvalMetricCards({ run, previous }: EvalMetricCardsProps) {
  const t = useTranslations("eval.metrics");
  const wantsChange = previous !== undefined;
  const blocker = wantsChange ? changeBlocker(run, previous) : null;
  const comparable = wantsChange && previous && blocker === null ? previous : null;
  return (
    <section aria-label={t("label")}>
      <div style={ROW_STYLE}>
        {METRIC_SPECS.map((spec) => {
          const { text, note } = spec.value(run);
          return (
            <div key={spec.key} style={CELL_STYLE}>
              <MetricCard label={t(`names.${spec.key}`)} value={note ? `${text} ${t(`cost.${note}`)}` : text} />
              {comparable && (
                <div style={CHANGE_STYLE} data-slot="change">
                  <DeltaText delta={metricDelta(spec, comparable, run)} unit={spec.unit} direction={spec.direction} />
                </div>
              )}
            </div>
          );
        })}
      </div>
      {blocker && <p style={{ fontSize: 13 }}>{t(`reason.${blocker}`)}</p>}
    </section>
  );
}
