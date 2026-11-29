/* PullsView — /repos/:repoId/pulls. The PR table with its filter bar, or the
   repo access banner in its place (spec 005, rule 8). It renders the state of
   usePullsView by `kind` and holds no logic of its own. */
"use client";

import { useTranslations } from "next-intl";
import { AutoTriggerStatus } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { COLUMN_KEYS } from "../../constants";
import { s } from "../../styles";
import { FilterBar } from "../FilterBar";
import { PullsList } from "../PullsList";
import { RepoAccessBanner } from "../RepoAccessBanner";
import { usePullsView } from "./hooks/usePullsView";

export function PullsView() {
  const t = useTranslations("prReview");
  const { repoId, repoFullName, repoNotFound, state, filters, refresh, refreshing } = usePullsView();
  const repoName = repoFullName ?? repoId;
  const crumb = [{ label: repoName, mono: true }, { label: t("list.breadcrumb") }];
  // The banner belongs to both: in place of the list, or above a fresh one.
  const access = state.kind === "unreachable" || state.kind === "list" ? state : null;

  // Stale/unknown :repoId → friendly empty state instead of a 404 error.
  if (repoNotFound) {
    return (
      <AppShell crumb={crumb}>
        <RepoNotFound />
      </AppShell>
    );
  }

  return (
    <AppShell crumb={crumb}>
      <div style={s.pageHeader}>
        <div>
          <h1 style={s.pageTitle}>{t("list.title")}</h1>
          {state.kind === "list" && (
            <p style={s.pageSubtitle}>
              {t("list.summary", { open: state.openCount, needsReview: state.needsReviewCount })}
            </p>
          )}
          {state.kind === "loading" && <p style={s.pageSubtitle}>{t("list.loading")}</p>}
        </div>
        <div style={s.headerActions}>
          <AutoTriggerStatus on={false} />
        </div>
      </div>

      {access && (
        <RepoAccessBanner
          repoFullName={repoName}
          problem={access.problem}
          onRetry={access.retry}
          retrying={access.retrying}
          pullsHidden={access.kind === "unreachable"}
        />
      )}

      {state.kind !== "unreachable" && (
        <div style={s.tableCard}>
          <FilterBar
            active={filters.status}
            onActive={filters.onStatus}
            query={filters.query}
            onQuery={filters.onQuery}
            sort={filters.sort}
            onSort={filters.onSort}
            onRefresh={refresh}
            refreshing={refreshing}
          />
          <div style={s.headRow}>
            {COLUMN_KEYS.map((key, column) => (
              <div key={key} style={s.headCell(column === COLUMN_KEYS.length - 1)}>
                {t(`list.columns.${key}`)}
              </div>
            ))}
          </div>
          <PullsList
            pulls={state.kind === "list" ? state.pulls : []}
            repoId={repoId}
            repoFullName={repoFullName}
            status={filters.status}
            loading={state.kind === "loading"}
            error={state.kind === "error" ? state.error : null}
            onRetry={state.kind === "error" ? state.reload : () => undefined}
          />
        </div>
      )}
    </AppShell>
  );
}
