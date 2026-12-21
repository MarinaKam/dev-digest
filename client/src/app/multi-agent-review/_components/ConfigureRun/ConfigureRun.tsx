"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useConfigureRun } from "./hooks/useConfigureRun";
import { multiAgentEstimate } from "@/lib/utils/multiAgentEstimate";
import { Estimate } from "../Estimate";

export function ConfigureRun({ onCancel }: { onCancel: () => void }) {
  const t = useTranslations("multiAgent");
  const { repos, repoId, chooseRepo, prId, setPrId, pulls, selection, unavailable } = useConfigureRun();
  return <section style={{ maxWidth: 760, margin: "0 auto", padding: "24px 28px 44px", display: "grid", gap: 20 }}>
    <h1>{t("configure")}</h1>
    <p>{t("description")}</p>
    <h2>{t("stepOne")}</h2>
    {repos.isLoading && <Skeleton height={40} />}
    {repos.isError && <ErrorState title={t("error")} onRetry={() => { void repos.refetch(); }} />}
    <label>{t("repo")}<select value={repoId} disabled={selection.pending} onChange={(event) => chooseRepo(event.target.value)} style={{ width: "100%" }}>
      <option value="">{t("chooseRepo")}</option>{repos.data?.map((repo) => <option key={repo.id} value={repo.id}>{repo.full_name}</option>)}
    </select></label>
    <label>{t("pr")}<select value={prId} disabled={!repoId || selection.pending} onChange={(event) => setPrId(event.target.value)} style={{ width: "100%" }}>
      <option value="">{t("choosePr")}</option>{pulls.data?.map((pull) => <option key={pull.id ?? pull.number} value={pull.id ?? ""} disabled={!pull.id}>#{pull.number} {pull.title}</option>)}
    </select></label>
    {repoId && pulls.isLoading && <Skeleton height={40} />}
    {pulls.isError && <ErrorState title={t("error")} onRetry={() => { void pulls.refetch(); }} />}
    {repoId && !pulls.isError && pulls.data?.length === 0 && <EmptyState title={t("noPulls")} />}
    <h2>{t("stepTwo")}</h2>
    {selection.loading && <Skeleton height={80} />}
    {selection.error && <ErrorState title={t("error")} onRetry={selection.retry} />}
    {selection.agents.length === 0 && !selection.loading && !selection.error && <EmptyState title={t("noAgents")} />}
    <fieldset disabled={selection.pending} style={{ border: 0, display: "grid", gap: 12 }}>
      <legend>{t("pick")}</legend>
      {selection.agents.map((agent) => <label key={agent.id} style={{ padding: 12, border: "1px solid var(--border)", borderRadius: 8 }}>
        <input type="checkbox" checked={selection.ids.includes(agent.id)} onChange={() => selection.toggle(agent.id)} /> {agent.name}
        <p>{agent.description}</p><small><Estimate value={multiAgentEstimate([agent.id], selection.estimates)} /></small>
      </label>)}
    </fieldset>
    <Link href="/agents">{t("configureAgents")}</Link>
    <p aria-live="polite"><Estimate value={selection.estimate} /></p><small>{t("estimateNote")}</small>
    {!prId && <p>{t("missingPr")}</p>}{!selection.loading && !selection.error && !selection.ids.length && <p>{t("missingAgents")}</p>}
    {selection.launchError && <p role="alert">{t("launchError")} <Link href="/multi-agent-review">{t("latest")}</Link></p>}
    <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
      <Button disabled={unavailable} onClick={() => { void selection.submit(); }}>{selection.pending ? t("pending") : t("run", { count: selection.ids.length })}</Button>
      <Button kind="ghost" disabled={selection.pending} onClick={onCancel}>{t("cancel")}</Button>
    </div>
  </section>;
}
