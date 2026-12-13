import { useTranslations } from "next-intl";
import type { EvalRunSummary } from "@devdigest/shared";
import { LineChart } from "@devdigest/ui";
import { formatStarted } from "@/components/eval-runs";
import { costText } from "../helpers";

const DD = { margin: 0 } as const;

/** Trend of `done` runs, oldest first (AC-46..48). Lines differ by dash and marker as well as colour (WCAG 1.4.1). */
export function TrendChart({ runs }: { runs: readonly EvalRunSummary[] }) {
  const t = useTranslations("eval.dashboard.trend");
  const h = useTranslations("eval.history");
  const versions = new Set(runs.map((r) => r.dataset_version));
  const series = [
    { name: t("recall"), color: "var(--accent)", data: runs.map((r) => r.recall), marker: "circle" as const },
    { name: t("precision"), color: "var(--ok)", data: runs.map((r) => r.precision), dash: "6 3", marker: "square" as const },
    { name: t("grounding"), color: "var(--warn)", data: runs.map((r) => r.grounding_pass_rate),
      dash: "2 3",
      marker: "triangle" as const,
    },
  ];
  return (
    <section aria-label={t("label")}>
      <h2 style={{ fontSize: 18, fontWeight: 700, margin: "0 0 8px" }}>{t("title")}</h2>
      {versions.size > 1 && <p role="status">{t("warning")}</p>}
      <LineChart
        series={series}
        autoRange
        dots
        legend
        w={900}
        segments={runs.map((r) => `v${r.dataset_version}`)}
        pointLabel={(i) => t("point", { started: formatStarted(runs[i]?.started_at ?? "") })}
        renderTooltip={(i) => {
          const r = runs[i];
          if (!r) return null;
          return (
            <dl style={DD}>
              <dt>{h("columns.model")}</dt>
              <dd style={DD}>{r.model}</dd>
              <dt>{h("columns.promptVersion")}</dt>
              <dd style={DD}>{h("version", { version: r.agent_version })}</dd>
              <dt>{h("columns.datasetVersion")}</dt>
              <dd style={DD}>{h("version", { version: r.dataset_version })}</dd>
              <dt>{h("columns.cost")}</dt>
              <dd style={DD}>{costText(r, (n) => h(`cost.${n}`))}</dd>
              <dt>{h("columns.trials")}</dt>
              <dd style={DD}>{r.trials}</dd>
            </dl>
          );
        }}
      />
    </section>
  );
}
