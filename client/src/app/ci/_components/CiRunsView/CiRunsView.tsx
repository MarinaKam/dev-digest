"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useCiInstallations } from "@/lib/hooks/ci";
import { useCiRuns, useRefreshCi } from "@/lib/hooks/ci-runs";
import { useQueryParams } from "@/lib/query-params";
import { RunsTable } from "./RunsTable";

const INPUT = { padding: "8px 10px", border: "1px solid var(--border-strong)", borderRadius: 6, background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: 13 } as const;
const ROW = { display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" } as const;
export function CiRunsView() {
  const t = useTranslations("ci");
  const query = useQueryParams();
  const runs = useCiRuns();
  const installations = useCiInstallations();
  const refresh = useRefreshCi();
  const [installationId, setInstallationId] = useState("");
  const repo = query.get("repo") ?? "";
  const agent = query.get("agent") ?? "";
  const rows = runs.data ?? [];
  const visible = rows.filter((run) => (!repo || run.repo === repo) && (!agent || run.agent_id === agent));
  const repos = [...new Set(rows.map((run) => run.repo))];
  const agents = [...new Map(rows.flatMap((run) => run.agent_id ? [[run.agent_id, run.agent ?? t("unknown")] as const] : [])).entries()];
  return <AppShell crumb={[{ label: t("runsTitle") }]}>
    <main style={{ padding: 24, display: "grid", gap: 24 }}>
      <header><h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>{t("runsTitle")}</h1>
        <p style={{ marginTop: 4, fontSize: 13, color: "var(--text-muted)" }}>{t("runs.subtitle")}</p></header>
      <div style={{ ...ROW, padding: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)", fontSize: 13 }}>
        <label>{t("repoFilter")} <select style={INPUT} value={repo} onChange={(event) => query.set("repo", event.target.value || null)}>
          <option value="">{t("all")}</option>{repos.map((name) => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label>{t("agentFilter")} <select style={INPUT} value={agent} onChange={(event) => query.set("agent", event.target.value || null)}>
          <option value="">{t("all")}</option>{agents.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>{t("installationFilter")} <select style={INPUT} value={installationId} onChange={(event) => setInstallationId(event.target.value)}>
          <option value="">{t("chooseInstallation")}</option>
          {installations.data?.map((item) => <option key={item.id} value={item.id}>{item.repo}</option>)}
        </select></label>
        <Button size="sm" icon="RefreshCw" loading={refresh.isPending} disabled={!installationId} onClick={() => refresh.mutate(installationId)}>{t("refresh")}</Button>
      </div>
      {installations.isError && <ErrorState body={t("loadError")} onRetry={() => installations.refetch()} />}
      {refresh.isError && <p role="alert" style={{ color: "var(--crit)", fontSize: 13 }}>{t("refreshError")}</p>}
      {refresh.data && <p role="status" style={{ color: "var(--text-secondary)", fontSize: 13 }}>{t("refreshed", { imported: refresh.data.imported, skipped: refresh.data.skipped })}{refresh.data.degraded ? ` ${t("degraded")}` : ""}{refresh.data.incomplete ? ` ${t("incomplete")}` : ""}</p>}
      {runs.isLoading && <Skeleton height={160} />}
      {runs.isError && <ErrorState body={t("loadError")} onRetry={() => runs.refetch()} />}
      {!runs.isLoading && !runs.isError && visible.length === 0 && <EmptyState icon="Workflow" title={t("noRuns")} />}
      {visible.length > 0 && <RunsTable runs={visible} />}
    </main>
  </AppShell>;
}
