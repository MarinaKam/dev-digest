"use client";

import type { ReactElement } from "react";
import { useTranslations } from "next-intl";
import type { OnboardingView as OnboardingViewData } from "@devdigest/shared";
import { EmptyState } from "@devdigest/ui";
import { TourReady } from "./TourReady";

interface TourStateProps {
  view: OnboardingViewData;
  generating: boolean;
  repoFullName: string;
  onGenerate: () => void;
}

/** The body for each server state of the tour (AC-3 to AC-7). */
export function TourState({ view, generating, repoFullName, onGenerate }: TourStateProps): ReactElement | null {
  const t = useTranslations("onboardingTour");

  // A tour that exists stays on screen while a new one is generated.
  if (view.tour && (view.state === "ready" || view.state === "generating")) {
    return (
      <TourReady
        tour={view.tour}
        stale={view.stale}
        generating={generating}
        repoFullName={repoFullName}
        onRegenerate={onGenerate}
      />
    );
  }
  switch (view.state) {
    case "unavailable":
      return <EmptyState icon="GitBranch" title={t("empty.unavailable")} body={t("empty.unavailableHint")} />;
    case "generating":
      return (
        <EmptyState
          icon="RefreshCw"
          title={t("generating.title")}
          body={t("generating.hint")}
          cta={t("empty.generate")}
          ctaLoading
        />
      );
    case "failed":
      return (
        <EmptyState
          icon="AlertTriangle"
          title={t("failed.title")}
          body={view.error ?? t("failed.hint")}
          cta={t("header.regenerate")}
          onCta={onGenerate}
          ctaLoading={generating}
        />
      );
    case "none":
      return (
        <EmptyState
          icon="FileText"
          title={t("empty.none")}
          body={t("empty.noneHint")}
          cta={t("empty.generate")}
          onCta={onGenerate}
          ctaLoading={generating}
        />
      );
    default:
      return null;
  }
}
