"use client";

import { useTranslations } from "next-intl";
import type { OnboardingTour } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { partialReasonMessageKey, reasonMessageKey } from "@/lib/onboarding";
import { s } from "./styles";

interface TourBannersProps {
  tour: OnboardingTour;
  /** The index moved since the tour was generated (AC-9). */
  stale: boolean;
  /** A generation runs: Regenerate is disabled (AC-6). */
  generating: boolean;
  onRegenerate: () => void;
}

/** Notices above the tour: stale (AC-9), partial index (AC-19a), skeleton reason (AC-21). */
export function TourBanners({ tour, stale, generating, onRegenerate }: TourBannersProps) {
  const t = useTranslations("onboardingTour");
  const skeletonReason = tour.outcome === "skeleton" ? tour.degraded_reason : null;

  return (
    <div style={s.stack}>
      {stale && (
        <div role="status" style={s.notice}>
          <Button kind="ghost" size="sm" disabled={generating} onClick={onRegenerate}>
            {t("stale.notice")}
          </Button>
        </div>
      )}
      {tour.index_partial_reason && (
        <div role="status" style={s.notice}>
          {t("partial.notice", { reason: t(partialReasonMessageKey(tour.index_partial_reason)) })}
        </div>
      )}
      {skeletonReason && (
        <div role="status" style={s.notice}>
          <span style={s.text}>
            <strong>{t("skeleton.title")}</strong> · {t(reasonMessageKey(skeletonReason))}
          </span>
          <Button size="sm" disabled={generating} onClick={onRegenerate}>
            {t("skeleton.regenerate")}
          </Button>
        </div>
      )}
    </div>
  );
}
