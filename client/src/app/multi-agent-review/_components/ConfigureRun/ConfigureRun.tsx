"use client";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Card, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { useConfigureRun } from "./hooks/useConfigureRun";
import { multiAgentEstimate } from "@/lib/utils/multiAgentEstimate";
import { Estimate } from "../Estimate";

import { s, agentCard } from "./styles";
import { s as common } from "../styles";

interface ConfigureRunProps { onCancel: () => void }

export function ConfigureRun({ onCancel }: ConfigureRunProps) {
  const t = useTranslations("multiAgent");
  const { repos, repoId, chooseRepo, prId, setPrId, pulls, selection, unavailable } = useConfigureRun();
  return <section style={s.page}>
    <h1 style={common.title}>{t("configure")}</h1>
    <p style={common.subtitle}>{t("description")}</p>
    <Card pad={false} style={s.card}>
    <div style={s.section}>
    <h2 style={common.sectionTitle}>{t("stepOne")}</h2>
    {repos.isLoading && <Skeleton height={40} />}
    {repos.isError && <ErrorState title={t("error")} onRetry={() => { void repos.refetch(); }} />}
    <div style={s.pickers}>
    <label style={s.field}>{t("repo")}<select value={repoId} disabled={selection.pending} onChange={(event) => chooseRepo(event.target.value)} style={s.select}>
      <option value="">{t("chooseRepo")}</option>{repos.data?.map((repo) => <option key={repo.id} value={repo.id}>{repo.full_name}</option>)}
    </select></label>
    <label style={s.field}>{t("pr")}<select value={prId} disabled={!repoId || selection.pending} onChange={(event) => setPrId(event.target.value)} style={s.select}>
      <option value="">{t("choosePr")}</option>{pulls.data?.map((pull) => <option key={pull.id ?? pull.number} value={pull.id ?? ""} disabled={!pull.id}>#{pull.number} {pull.title}</option>)}
    </select></label>
    </div>
    {repoId && pulls.isLoading && <Skeleton height={40} />}
    {pulls.isError && <ErrorState title={t("error")} onRetry={() => { void pulls.refetch(); }} />}
    {repoId && !pulls.isError && pulls.data?.length === 0 && <EmptyState title={t("noPulls")} />}
    </div>
    <fieldset disabled={selection.pending} style={s.agents}>
      <legend style={s.legend}>{t("stepTwo")}</legend>
    {selection.loading && <Skeleton height={80} />}
    {selection.error && <ErrorState title={t("error")} onRetry={selection.retry} />}
    {selection.agents.length === 0 && !selection.loading && !selection.error && <EmptyState title={t("noAgents")} />}
      {selection.agents.map((agent) => <label key={agent.id} style={agentCard(selection.ids.includes(agent.id))}>
        <input style={s.checkbox} type="checkbox" checked={selection.ids.includes(agent.id)} onChange={() => selection.toggle(agent.id)} />
        <span style={s.agentMain}>
          <span style={s.copy}><span style={s.name}>{agent.name}</span><span style={s.description}>{agent.description}</span></span>
          <span style={s.estimate}><Estimate value={multiAgentEstimate([agent.id], selection.estimates)} compact /></span>
        </span>
      </label>)}
    </fieldset>
    <footer style={s.footer}>
    <div><p style={s.summary} aria-live="polite"><Estimate value={selection.estimate} /></p><p style={common.muted}>{t("estimateNote")}</p></div>
    {!prId && <p style={common.muted}>{t("missingPr")}</p>}{!selection.loading && !selection.error && !selection.ids.length && <p style={common.muted}>{t("missingAgents")}</p>}
    {selection.launchError && <p role="alert" style={common.error}>{t("launchError")} <Link href="/multi-agent-review">{t("latest")}</Link></p>}
    <div style={s.actions}>
      <Link href="/agents" style={common.link}>{t("configureAgents")}</Link>
      <div style={common.row}>
      <Button kind="primary" icon="Sparkles" loading={selection.pending} disabled={unavailable} onClick={() => { void selection.submit(); }}>{selection.pending ? t("pending") : t("run", { count: selection.ids.length })}</Button>
      <Button kind="ghost" disabled={selection.pending} onClick={onCancel}>{t("cancel")}</Button>
      </div>
    </div>
    </footer>
    </Card>
  </section>;
}
