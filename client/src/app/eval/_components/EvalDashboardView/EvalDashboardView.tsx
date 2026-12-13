"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RunStatus } from "@/components/eval-runs";
import { formatStarted } from "@/components/eval-runs/RunHistory/helpers";
import { useEvalDashboard } from "@/lib/hooks/evals";
import { formatMetric } from "@/lib/eval-metrics";
import { RecentRuns } from "./RecentRuns";

const LIST = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } as const;
const ROW = {
  display: "flex",
  alignItems: "center",
  gap: 12,
  flexWrap: "wrap",
  padding: "10px 12px",
  border: "1px solid var(--border)",
  borderRadius: 8,
} as const;

/** /eval: every agent with its latest run, and the latest runs of all agents. */
export function EvalDashboardView() {
  const t = useTranslations("eval.dashboard");
  const h = useTranslations("eval.history");
  const { data, isLoading, isError, refetch } = useEvalDashboard();
  const crumb = [{ label: t("breadcrumb") }];

  let body: ReactNode;
  if (isError) {
    body = (
      <div role="alert">
        <p>{t("error")}</p>
        <Button size="sm" onClick={() => refetch()}>
          {t("retry")}
        </Button>
      </div>
    );
  } else if (isLoading || !data) {
    body = (
      <div role="status" aria-busy="true" aria-label={t("loading")}>
        <Skeleton height={80} />
      </div>
    );
  } else {
    body = (
      <>
        <section aria-label={t("agentsTitle")}>
          <h2>{t("agentsTitle")}</h2>
          <ul style={LIST}>
            {data.agents.map((a) => (
              <li key={a.id} style={ROW}>
                <Link href={`/eval/${a.id}`} aria-label={t("openAgent", { agent: a.name })}>
                  {a.name}
                </Link>
                <span>{a.model}</span>
                {a.latest_run ? (
                  <>
                    <RunStatus status={a.latest_run.status} />
                    <span>{formatStarted(a.latest_run.started_at)}</span>
                    <span>
                      {h("columns.recall")} {formatMetric(a.latest_run.recall, a.latest_run.status)}
                    </span>
                  </>
                ) : (
                  <span>{t("noRuns")}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
        <section aria-label={t("recentTitle")}>
          <h2>{t("recentTitle")}</h2>
          {data.recent_runs.length === 0 ? <p>{t("recentEmpty")}</p> : <RecentRuns runs={data.recent_runs} />}
        </section>
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 20 }}>
        <h1 style={{ margin: 0 }}>{t("title")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
