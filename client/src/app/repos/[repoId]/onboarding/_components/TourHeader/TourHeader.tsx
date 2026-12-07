"use client";

import { useFormatter, useNow, useTranslations } from "next-intl";
import type { OnboardingTour } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { useCopyFeedback } from "@/lib/hooks/useCopyFeedback";
import { filesSubline, formatCost } from "@/lib/onboarding";
import { modelLabel } from "./helpers";
import { s } from "./styles";

interface TourHeaderProps {
  tour: OnboardingTour;
  /** The repository name, without the owner. */
  repoName: string;
  /** A generation runs: Regenerate is disabled (AC-6). */
  generating: boolean;
  onRegenerate: () => void;
}

const NAME_MARK = "\u0001";
const AGE_REFRESH_MS = 30_000;

/** Title, subline (files, age, model and cost), Regenerate and Share link (AC-7, AC-8, AC-26, AC-29). */
export function TourHeader({ tour, repoName, generating, onRegenerate }: TourHeaderProps) {
  const t = useTranslations("onboardingTour");
  const format = useFormatter();
  const now = useNow({ updateInterval: AGE_REFRESH_MS });
  const { status, copy } = useCopyFeedback();

  // The name sits inside the translated sentence; split on a mark to style it.
  const [before, after = ""] = t("header.title", { repo: NAME_MARK }).split(NAME_MARK);
  // Clamp to now: a clock a little ahead would read "in 55 seconds".
  const generatedAt = new Date(Math.min(new Date(tour.generated_at).getTime(), now.getTime()));
  const age = format.relativeTime(generatedAt, now);
  const ranModel = tour.llm_calls > 0 && tour.model !== null;
  const model = ranModel
    ? t("header.modelAndCost", { model: modelLabel(tour.model), cost: formatCost(tour.cost_usd) })
    : t("header.noModelCall");

  return (
    <header style={s.header}>
      <div style={s.text}>
        <h1 style={s.title}>
          {before}
          <span style={s.name}>{repoName}</span>
          {after}
        </h1>
        <p style={s.subline}>
          {t("header.subline", { files: filesSubline(tour), age })} · {model}
        </p>
      </div>
      <div style={s.actions}>
        <Button kind="secondary" disabled={generating} onClick={onRegenerate}>
          {generating ? t("header.regenerating") : t("header.regenerate")}
        </Button>
        <Button kind="secondary" icon="Link" onClick={() => void copy(window.location.href)}>
          {t("header.shareLink")}
        </Button>
        <span role="status" aria-live="polite" style={s.feedback}>
          {status === "copied" && t("actions.copied")}
          {status === "failed" && t("actions.copyFailed")}
        </span>
      </div>
    </header>
  );
}
