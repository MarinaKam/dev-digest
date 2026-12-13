/* OnboardingView — /repos/:repoId/onboarding. Renders the state of the tour
   (loading, error, then one body per server state in TourState); the data and
   the generate action come from useOnboardingPage. */
"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import { RepoNotFound } from "@/components/repo-not-found";
import { TourState } from "./TourState";
import { useOnboardingPage } from "./hooks/useOnboardingPage";
import { s } from "./styles";

export function OnboardingView() {
  const t = useTranslations("onboardingTour");
  const page = useOnboardingPage();
  const { view } = page;
  const crumb = [{ label: page.repoFullName ?? page.repoId, mono: true }, { label: t("page.title") }];

  let body = null;
  if (page.repoNotFound) {
    body = <RepoNotFound />;
  } else if (page.loading || (view && !page.repoFullName)) {
    body = (
      <div style={s.skeleton}>
        <Skeleton height={20} width="30%" />
        <Skeleton height={14} />
        <Skeleton height={14} width="80%" />
      </div>
    );
  } else if (page.error || !view) {
    body = <ErrorState title={t("page.loadError")} onRetry={page.reload} />;
  } else {
    body = (
      <div style={s.page}>
        {page.startFailed && (
          <p role="alert" style={s.alert}>
            {t("failed.title")}
          </p>
        )}
        <TourState
          view={view}
          generating={page.generating}
          repoFullName={page.repoFullName ?? ""}
          onGenerate={page.generate}
        />
      </div>
    );
  }

  return <AppShell crumb={crumb}>{body}</AppShell>;
}
