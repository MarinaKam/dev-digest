/* PrDetailView — /repos/:repoId/pulls/:number. Header (run a review), then one
   of three tabs: Overview, Agent runs (timeline + review runs + live status)
   and Files changed. The active tab and the open run trace live in the URL
   query (?tab, ?trace). */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { ApiError } from "@/lib/api";
import { githubPrUrl } from "@/lib/github-urls";
import { DiffTab } from "../DiffTab";
import { FindingsTab } from "../FindingsTab";
import { OverviewTab } from "../OverviewTab";
import { PrDetailHeader } from "../PrDetailHeader";
import { RunTraceDrawer } from "@/components/run-trace/RunTraceDrawer";
import { usePrDetail } from "./hooks/usePrDetail";
import { s } from "./styles";

export function PrDetailView() {
  const t = useTranslations("prReview");
  const d = usePrDetail();
  const { repoId, number, pr, prId, repoFullName, tab, traceRunId, tracedReview } = d;

  const pullsHref = `/repos/${repoId}/pulls`;
  const crumb = [
    { label: repoFullName ?? repoId, mono: true, href: pullsHref },
    { label: t("list.breadcrumb"), href: pullsHref },
    { label: `#${number}`, mono: true },
  ];

  // Stale/unknown :repoId → friendly empty state instead of a 404 error.
  if (d.repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  if (d.loading) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.loading}>
          <Skeleton height={28} width={420} />
          <Skeleton height={16} width={300} />
          <Skeleton height={200} />
        </div>
      </AppShell>
    );
  }

  if (d.loadFailed || !pr || !prId) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState
          fullScreen
          title={t("detail.loadErrorTitle")}
          body={d.error instanceof ApiError ? d.error.message : t("detail.loadErrorBody", { number })}
          onRetry={d.retry}
        />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <PrDetailHeader
        pr={pr}
        prId={prId}
        tab={tab}
        findingsCount={d.findingsCount}
        githubUrl={repoFullName ? githubPrUrl(repoFullName, pr.number) : null}
        onSetTab={d.setTab}
        onRunStart={() => d.setTab("findings")}
      />

      <div style={s.body}>
        {tab === "overview" && <OverviewTab prId={prId} repoId={repoId} repoFullName={repoFullName} headSha={pr.head_sha} prBody={pr.body} />}

        {tab === "findings" && (
          <FindingsTab
            prId={prId}
            liveRunIds={d.liveRunIds}
            commits={pr.commits}
            repoFullName={repoFullName}
            headSha={pr.head_sha}
            onOpenTrace={d.openTrace}
            onRunDone={d.refreshLiveRuns}
          />
        )}

        {tab === "diff" && (
          <DiffTab
            prId={prId}
            files={pr.files}
            canComment={pr.status === "open"}
            repoFullName={repoFullName}
            headSha={pr.head_sha}
          />
        )}
      </div>

      {traceRunId && (
        <RunTraceDrawer
          runId={traceRunId}
          prId={prId}
          prNumber={pr.number}
          findings={tracedReview?.findings}
          agentName={tracedReview?.agent_name ?? null}
          onClose={d.closeTrace}
        />
      )}
    </AppShell>
  );
}
