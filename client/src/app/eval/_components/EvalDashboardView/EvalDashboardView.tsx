"use client";

import { useState } from "react";
import type { ReactNode } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Skeleton } from "@devdigest/ui";
import type { EvalDashboardAgent } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { RunStatus, formatStarted } from "@/components/eval-runs";
import { useEvalDashboard } from "@/lib/hooks/evals";
import { formatMetric } from "@/lib/eval-metrics";
import { RecentRuns } from "./RecentRuns";

const LIST = { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 } as const;
const ROW = {
  display: "flex",
  alignItems: "center",
  gap: 16,
  flexWrap: "wrap",
  padding: "12px 14px",
  border: "1px solid var(--border)",
  borderRadius: 8,
  color: "inherit",
  textDecoration: "none",
  fontSize: 13,
} as const;
const SECTION_TITLE = { fontSize: 18, fontWeight: 700, margin: "0 0 12px" } as const;
const MUTED = { color: "var(--text-muted)" } as const;

/** One agent as a link row: name, model, latest status and time, recall on the right. */
function AgentRow({ agent }: { agent: EvalDashboardAgent }) {
  const t = useTranslations("eval.dashboard");
  const h = useTranslations("eval.history");
  const [hovered, setHovered] = useState(false);
  const run = agent.latest_run;
  return (
    <li>
      <Link
        href={`/eval/${agent.id}`}
        aria-label={t("openAgent", { agent: agent.name })}
        style={{ ...ROW, background: hovered ? "var(--bg-hover)" : "var(--bg-elevated)" }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <span style={{ fontWeight: 700, fontSize: 14, flex: "1 1 180px", minWidth: 0 }}>{agent.name}</span>
        <span className="mono" style={{ ...MUTED, fontSize: 12 }}>{agent.model}</span>
        {run ? (
          <>
            <span style={MUTED}>
              <RunStatus status={run.status} />
            </span>
            <span style={MUTED}>{formatStarted(run.started_at)}</span>
            <span style={{ minWidth: 110, textAlign: "right", fontWeight: 600 }}>
              {h("columns.recall")} {formatMetric(run.recall, run.status)}
            </span>
          </>
        ) : (
          <span style={MUTED}>{t("noRuns")}</span>
        )}
      </Link>
    </li>
  );
}
/** /eval: every agent with its latest run, and the latest runs of all agents. */
export function EvalDashboardView() {
  const t = useTranslations("eval.dashboard");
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
          <h2 style={SECTION_TITLE}>{t("agentsTitle")}</h2>
          <ul style={LIST}>
            {data.agents.map((a) => (
              <AgentRow key={a.id} agent={a} />
            ))}
          </ul>
        </section>
        <section aria-label={t("recentTitle")}>
          <h2 style={SECTION_TITLE}>{t("recentTitle")}</h2>
          {data.recent_runs.length === 0 ? <p>{t("recentEmpty")}</p> : <RecentRuns runs={data.recent_runs} />}
        </section>
      </>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 28 }}>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>{t("title")}</h1>
        {body}
      </div>
    </AppShell>
  );
}
