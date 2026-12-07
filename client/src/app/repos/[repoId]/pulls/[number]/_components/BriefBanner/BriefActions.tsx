"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { shortSha } from "./helpers";
import { s } from "./styles";

interface BriefActionsProps {
  /** Head sha the brief was generated for. */
  sha: string;
  stale: boolean;
  onRefresh: () => void;
}

/** Refresh control and, when the PR moved on, the stale marker. */
export function BriefActions({ sha, stale, onRefresh }: BriefActionsProps) {
  const t = useTranslations("brief");
  return (
    <span style={s.actions}>
      {stale && <span style={s.stale}>{t("stale", { sha: shortSha(sha) })}</span>}
      <Button kind="ghost" size="sm" icon="RefreshCw" onClick={onRefresh}>
        {t("refresh")}
      </Button>
    </span>
  );
}
