"use client";

import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { useEvalDashboard } from "@/lib/hooks/evals";
import { AgentBody } from "./AgentBody";

/** /eval/:agentId: the agent is read from the dashboard feed; an unknown id is a not-found state. */
export function EvalAgentView() {
  const t = useTranslations("eval.dashboard");
  const { agentId } = useParams<{ agentId: string }>();
  const dashboard = useEvalDashboard();
  const agent = dashboard.data?.agents.find((a) => a.id === agentId);
  const crumb = [{ label: t("breadcrumb"), href: "/eval" }, { label: agent?.name ?? t("agentFallback") }];

  if (dashboard.isError || (dashboard.data && !agent)) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={dashboard.isError ? t("error") : t("notFoundTitle")}
          body={dashboard.isError ? "" : t("notFoundBody")}
          onRetry={dashboard.isError ? () => dashboard.refetch() : undefined}
        />
      </AppShell>
    );
  }
  return (
    <AppShell crumb={crumb}>
      <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 20 }}>
        {agent ? (
          <>
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" }}>{agent.name}</h1>
            <AgentBody agent={agent} />
          </>
        ) : (
          <div role="status" aria-busy="true" aria-label={t("loading")}>
            <Skeleton height={120} />
          </div>
        )}
      </div>
    </AppShell>
  );
}
