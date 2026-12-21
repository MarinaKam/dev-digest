"use client";
import { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Button, Card, EmptyState, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { CiFailOn, Agent } from "@devdigest/shared";
import { useCiInstallations } from "@/lib/hooks/ci";
import { useCiRuns, useRefreshCi } from "@/lib/hooks/ci-runs";
import { useUpdateAgent } from "@/lib/hooks/agents";
import { ExportWizard } from "./ExportWizard";
import { CiRunHistory } from "./CiRunHistory";
import { styles as s } from "./styles";

const POLICIES = ["critical", "warning", "any", "never"] as const satisfies readonly CiFailOn[];

interface CiTabProps { agent: Agent }
export function CiTab({ agent }: CiTabProps) {
  const t = useTranslations("ci");
  const installations = useCiInstallations(agent.id);
  const history = useCiRuns();
  const refresh = useRefreshCi();
  const update = useUpdateAgent();
  const [open, setOpen] = useState(false);
  const runs = history.data?.filter((run) => run.agent_id === agent.id) ?? [];
  return (
    <section style={s.wrap}>
      <div style={{ ...s.row, alignItems: "flex-start" }}>
        <div style={{ flex: 1 }}><h2 style={s.heading}>{t("title")}</h2><p style={{ ...s.muted, marginTop: 4 }}>{t("ciTab.subtitle")}</p></div>
        <Button kind="primary" size="sm" icon="Plus" onClick={() => setOpen(true)}>{t("add")}</Button>
      </div>
      <label style={{ display: "grid", gap: 8, maxWidth: 360, fontSize: 13, fontWeight: 600 }}>{t("failOn")}
        <select style={s.input} value={agent.ci_fail_on} disabled={update.isPending} onChange={(event) => update.mutate({ id: agent.id, patch: { ci_fail_on: (POLICIES.find((policy) => policy === event.target.value) ?? "critical") } })}>
          {POLICIES.map((policy) => <option key={policy} value={policy}>{t(`policies.${policy}`)}</option>)}
        </select>
      </label>
      <p style={s.muted}>{t("policyHint")}</p>
      {update.isError && <p role="alert">{t("saveError")}</p>}
      <SectionLabel>{t("installationsTitle")}</SectionLabel>
      {installations.isLoading && <Skeleton height={80} />}
      {installations.isError && <ErrorState body={t("loadError")} onRetry={() => installations.refetch()} />}
      {installations.data?.length === 0 && <EmptyState icon="Workflow" title={t("noInstallations")} body={t("installHint")} cta={t("add")} onCta={() => setOpen(true)} />}
      {installations.data?.map((installation) => (
        <Card key={installation.id} style={s.card}>
          <div style={s.row}><strong style={{ fontSize: 14 }}>{installation.repo}</strong>
            <Badge dot color={installation.status === "active" ? "var(--ok)" : "var(--warn)"}>{t(`statuses.${installation.status}`)}</Badge>
            <Badge mono>{t("wizard.github")}</Badge>
          </div>
          <span className="mono" style={s.muted}>{t("workflowVersion", { version: installation.workflow_version ?? "—" })}</span>
          <span style={s.muted}>{t("installedPolicy", { policy: t(`policies.${installation.ci_fail_on}`) })}</span>
          {installation.ci_fail_on !== agent.ci_fail_on && <p style={s.notice}>{t("drift")}</p>}
          <div style={s.row}>
            {installation.pr_url && <a href={installation.pr_url} target="_blank" rel="noreferrer">{t("openPr")}</a>}
            <Button size="sm" icon="RefreshCw" loading={refresh.isPending} onClick={() => refresh.mutate(installation.id)}>{t("refresh")}</Button>
          </div>
        </Card>
      ))}
      {refresh.isError && <p role="alert">{t("refreshError")}</p>}
      {refresh.data && <p role="status">{t("refreshed", { imported: refresh.data.imported, skipped: refresh.data.skipped })}{refresh.data.degraded ? ` ${t("degraded")}` : ""}{refresh.data.incomplete ? ` ${t("incomplete")}` : ""}</p>}
      <SectionLabel>{t("history")}</SectionLabel>
      {history.isLoading && <Skeleton height={60} />}
      {history.isError && <ErrorState body={t("loadError")} onRetry={() => history.refetch()} />}
      {!history.isLoading && !history.isError && runs.length === 0 && <p style={s.muted}>{t("noRuns")}</p>}
      {runs.length > 0 && <CiRunHistory runs={runs.slice(0, 10)} />}
      <Link href={`/ci?agent=${agent.id}`}>{t("allRuns")}</Link>
      {open && <ExportWizard agentId={agent.id} agentName={agent.name} onClose={() => setOpen(false)} />}
    </section>
  );
}
