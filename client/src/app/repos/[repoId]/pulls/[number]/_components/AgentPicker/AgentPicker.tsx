"use client";
import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import { multiAgentUrl, useLatestMultiAgentRun, useMultiAgentSelection } from "@/lib/hooks/multiAgentReview";

export function AgentPicker({ prId, onRunStart }: { prId: string; onRunStart?: () => void }) {
  const t = useTranslations("multiAgent");
  const selection = useMultiAgentSelection(prId, onRunStart);
  const latest = useLatestMultiAgentRun(prId);
  return <div style={{ position: "relative" }}>
    {latest.data && <Link href={multiAgentUrl(prId, latest.data.id)}>{t("title")}</Link>}
    {latest.isError && <Button kind="ghost" onClick={() => { void latest.refetch(); }}>{t("retry")}</Button>}
    <details>
      <summary style={{ cursor: "pointer", padding: 8 }}>{t("runAgents")}</summary>
      <div style={{ position: "absolute", right: 0, zIndex: 20, width: "min(360px, 85vw)", padding: 16, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 10, display: "grid", gap: 12 }}>
        <h3>{t("pick")}</h3>
        {selection.loading && <Skeleton height={60} />}
        {selection.error && <ErrorState title={t("error")} onRetry={selection.retry} />}
        {!selection.loading && !selection.error && !selection.agents.length && <p>{t("noAgents")}</p>}
        {selection.agents.map((agent) => {
          const hint = selection.estimates.find((estimate) => estimate.agent_id === agent.id);
          return <label key={agent.id}>
            <input type="checkbox" checked={selection.ids.includes(agent.id)} disabled={selection.pending} onChange={() => selection.toggle(agent.id)} /> {agent.name}
            <p>{agent.description}</p><small>
              {hint?.est_duration_ms == null ? t("noHistory") : t("time", { value: (hint.est_duration_ms / 1000).toFixed(1) })} · {hint?.est_cost_usd == null ? t("unknown") : t("cost", { value: formatMultiAgentCost(hint.est_cost_usd) })}
            </small>
          </label>;
        })}
        <PickerEstimate estimate={selection.estimate} />
        <small>{t("estimateNote")}</small>
        {!selection.loading && !selection.error && !selection.ids.length && <p>{t("missingAgents")}</p>}
        {selection.launchError && <p role="alert">{t("launchError")} <Link href="/multi-agent-review">{t("latest")}</Link></p>}
        <Button disabled={!selection.ids.length || selection.pending || selection.loading || selection.error} onClick={() => { void selection.submit(); }}>{selection.pending ? t("pending") : t("run", { count: selection.ids.length })}</Button>
        <Link href="/agents">{t("configureAgents")}</Link>
      </div>
    </details>
  </div>;
}

function PickerEstimate({ estimate }: { estimate: ReturnType<typeof useMultiAgentSelection>["estimate"] }) {
  const t = useTranslations("multiAgent");
  return <p aria-live="polite">{estimate.missingDuration || estimate.missingCost ? t("partial", {
          duration: estimate.durationMs == null ? t("noHistory") : t("time", { value: (estimate.durationMs / 1000).toFixed(1) }),
          cost: estimate.costUsd == null ? t("unknown") : t("cost", { value: formatMultiAgentCost(estimate.costUsd) }),
          timeMissing: estimate.missingDuration, costMissing: estimate.missingCost,
        }) : t("estimate", { duration: ((estimate.durationMs ?? 0) / 1000).toFixed(1), cost: formatMultiAgentCost(estimate.costUsd) })}</p>;
}
