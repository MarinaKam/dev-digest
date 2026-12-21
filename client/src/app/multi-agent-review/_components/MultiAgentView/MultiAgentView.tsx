"use client";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useQueryParams } from "@/lib/query-params";
import { useLatestMultiAgentRun } from "@/lib/hooks/multiAgentReview";
import { ConfigureRun } from "../ConfigureRun";
import { ResultsView } from "../ResultsView";

import { s } from "../styles";

export function MultiAgentView() {
  const t = useTranslations("multiAgent");
  const query = useQueryParams();
  const latest = useLatestMultiAgentRun();
  const [cancelled, setCancelled] = useState(false);
  const configure = query.get("new") === "1" || (!latest.isPending && !latest.isError && !latest.data && !cancelled);
  return <AppShell crumb={[{ label: t("title") }]}>
    {configure ? <ConfigureRun onCancel={() => { setCancelled(true); query.set("new", null); }} /> : <div style={s.page}>
      <header style={s.header}>
        <h1 style={s.title}>{t("title")}</h1>
        <Button kind="primary" icon="Sparkles" onClick={() => query.set("new", "1")}>{t("start")}</Button>
      </header>
      {latest.isPending && <Skeleton height={120} />}
      {latest.isError && <ErrorState title={t("error")} onRetry={() => { void latest.refetch(); }} />}
      {!latest.isError && latest.data && <ResultsView prId={latest.data.pr_id} multiRunId={latest.data.id} />}
      {!latest.isPending && !latest.isError && !latest.data && <EmptyState title={t("noRuns")} />}
    </div>}
  </AppShell>;
}
