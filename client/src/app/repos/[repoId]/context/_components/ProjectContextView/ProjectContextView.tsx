/* ProjectContextView — /repos/:repoId/context. The repo's context documents:
   the list on the left, the selected one (preview or edit) on the right. It
   renders the state of useProjectContextPage and holds no logic of its own. */
"use client";

import { useTranslations } from "next-intl";
import { EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { DocListPane } from "../DocListPane";
import { DocViewer } from "../DocViewer";
import { useProjectContextPage } from "./hooks/useProjectContextPage";
import { s } from "./styles";

export function ProjectContextView() {
  const t = useTranslations("context");
  const page = useProjectContextPage();
  const { list, selectedPath } = page;
  const crumb = [{ label: page.repoFullName ?? page.repoId, mono: true }, { label: t("page.title") }];

  if (page.repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }
  if (page.loading) {
    return (
      <AppShell crumb={crumb}>
        <div style={s.skeleton}>
          <Skeleton height={20} width="30%" />
          <Skeleton height={14} />
          <Skeleton height={14} width="80%" />
        </div>
      </AppShell>
    );
  }
  // A failed re-read keeps the last list in `data`; the error wins over it.
  if (page.error || !list) {
    return (
      <AppShell crumb={crumb}>
        <ErrorState title={t("page.loadError")} onRetry={page.reload} />
      </AppShell>
    );
  }

  const cloneMissing = list.state === "clone_missing";
  return (
    <AppShell crumb={crumb}>
      <div style={s.layout}>
        <DocListPane
          repoId={page.repoId}
          list={list}
          visibleDocs={page.visibleDocs}
          selectedPath={selectedPath}
          onSelect={page.onSelect}
          query={page.query}
          onQuery={page.onQuery}
          loadedAt={page.loadedAt}
          refreshing={page.refreshing}
          onRefresh={page.reload}
        />
        <div style={s.main}>
          {cloneMissing && <EmptyState icon="GitBranch" title={t("page.cloneMissing")} />}
          {!cloneMissing && !selectedPath && (
            <EmptyState
              icon="FileText"
              title={t("page.empty.title")}
              body={t("page.empty.body", { globs: list.globs.join(", ") })}
            />
          )}
          {!cloneMissing && selectedPath && <DocViewer key={selectedPath} repoId={page.repoId} path={selectedPath} />}
        </div>
      </div>
    </AppShell>
  );
}
