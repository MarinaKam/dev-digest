"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useQueryParams } from "@/lib/query-params";
import { ResultsView } from "../../../_components/ResultsView";
import { ConfigureRun } from "../../../_components/ConfigureRun";

import { s } from "../../../_components/styles";

export function ComparisonView() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations("multiAgent");
  const query = useQueryParams();
  return <AppShell crumb={[{ label: t("title"), href: "/multi-agent-review" }]}>
    {query.get("new") === "1" ? <ConfigureRun onCancel={() => query.set("new", null)} /> :
      <div style={s.page}>
        <header style={s.header}>
          <h1 style={s.title}>{t("title")}</h1>
          <Button kind="primary" icon="Sparkles" onClick={() => query.set("new", "1")}>{t("start")}</Button>
        </header>
        <Link href="/multi-agent-review" style={{ ...s.link, display: "inline-block", marginBottom: 16 }}>{t("latest")}</Link>
        <ResultsView prId={id} multiRunId={query.get("multi_run_id")} />
      </div>}
  </AppShell>;
}
