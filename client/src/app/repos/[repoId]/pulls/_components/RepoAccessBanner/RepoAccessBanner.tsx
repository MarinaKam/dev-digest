/* RepoAccessBanner — why GitHub cannot be reached for this repo, and what to do
   about it (spec 005). Presentational: the view passes the problem and the retry. */
"use client";

import { useId } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button, Icon } from "@devdigest/ui";
import type { RepoAccessProblem } from "@devdigest/shared";
import { SETTINGS_HREF } from "../../constants";
import { ACCESS_MESSAGE_KEY } from "./constants";
import { s } from "./styles";

interface RepoAccessBannerProps {
  repoFullName: string;
  /** The repo's access problem; nothing is rendered when it is null. */
  problem: RepoAccessProblem | null;
  onRetry: () => void;
  /** A retry was sent, or the clone it started still runs. */
  retrying: boolean;
  /** The pull requests are hidden while the problem lasts (spec 005, rule 8). */
  pullsHidden?: boolean;
}

export function RepoAccessBanner({ repoFullName, problem, onRetry, retrying, pullsHidden }: RepoAccessBannerProps) {
  const t = useTranslations("prReview.access");
  const titleId = useId();
  if (!problem) return null;
  const key = ACCESS_MESSAGE_KEY[problem.code];

  return (
    <section aria-labelledby={titleId} style={s.banner}>
      <Icon.AlertTriangle size={18} style={s.icon} aria-hidden />
      <div style={s.body}>
        <h2 id={titleId} style={s.title}>
          {t(`${key}.title`, { repo: repoFullName })}
        </h2>
        <p style={s.text}>
          <span style={s.label}>{t("whyLabel")}: </span>
          <span>{t(`${key}.why`)}</span>
        </p>
        <p style={s.text}>
          <span style={s.label}>{t("fixLabel")}: </span>
          <span>{t(`${key}.fix`)}</span>
        </p>
        {pullsHidden && <p style={s.text}>{t("hiddenNote")}</p>}
        <div style={s.actions}>
          <Button kind="secondary" icon="RefreshCw" onClick={onRetry} loading={retrying}>
            {retrying ? t("retrying") : t("retry")}
          </Button>
          <Link href={SETTINGS_HREF} style={s.link}>
            {t("openSettings")}
          </Link>
        </div>
      </div>
    </section>
  );
}
