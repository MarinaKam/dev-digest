import { useEffect, useRef, useState } from "react";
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

const GAP = 12;
/** Narrowest tile; six of them in a row need this much width, otherwise the grid is 3 + 3. */
const MIN_TILE = 150;
const ONE_ROW_WIDTH = 6 * MIN_TILE + 5 * GAP;
const CELL_STYLE = { minWidth: 0 } as const;
/** 6 columns when the container fits six tiles, else 3 (jsdom and the first paint have no width: 3). */
function useColumns() {
  const ref = useRef<HTMLDivElement>(null);
  const [columns, setColumns] = useState(3);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(([entry]) => {
      setColumns((entry?.contentRect.width ?? 0) >= ONE_ROW_WIDTH ? 6 : 3);
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return { ref, columns };
}

const CHANGE_STYLE = { minHeight: 20, padding: "4px 2px 0", fontSize: 13 } as const;

/** Metric tiles of one run; the change line is a slot under each tile, filled only when a comparable previous run is given. */
export function EvalMetricCards({ run, previous }: EvalMetricCardsProps) {
  const t = useTranslations("eval.metrics");
  const { ref, columns } = useColumns();
  const wantsChange = previous !== undefined;
  const blocker = wantsChange ? changeBlocker(run, previous) : null;
  const comparable = wantsChange && previous && blocker === null ? previous : null;
  return (
    <section aria-label={t("label")}>
      <div ref={ref} style={{ display: "grid", gap: GAP, gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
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
      {blocker && <p style={{ fontSize: 13, margin: "12px 0 0", color: "var(--text-secondary)" }}>{t(`reason.${blocker}`)}</p>}
    </section>
  );
}
