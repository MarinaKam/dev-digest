"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useQueryParams } from "@/lib/query-params";
import { ResultsView } from "../../../_components/ResultsView";
import { ConfigureRun } from "../../../_components/ConfigureRun";

export function ComparisonView() {
  const { id } = useParams<{ id: string }>();
  const t = useTranslations("multiAgent");
  const query = useQueryParams();
  return <AppShell crumb={[{ label: t("title"), href: "/multi-agent-review" }]}>
    {query.get("new") === "1" ? <ConfigureRun onCancel={() => query.set("new", null)} /> :
      <div style={{ maxWidth: 1200, margin: "0 auto", padding: "24px 28px 44px", minWidth: 0 }}>
        <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, marginBottom: 20 }}>
          <h1>{t("title")}</h1>
          <Button onClick={() => query.set("new", "1")}>{t("start")}</Button>
        </header>
        <Link href="/multi-agent-review">{t("latest")}</Link>
        <ResultsView prId={id} multiRunId={query.get("multi_run_id")} />
      </div>}
  </AppShell>;
}
