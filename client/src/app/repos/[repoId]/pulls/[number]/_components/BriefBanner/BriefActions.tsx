"use client";

import { useTranslations } from "next-intl";
import { RefreshIconButton } from "../RefreshIconButton";
import { shortSha } from "./helpers";
import { s } from "./styles";

interface BriefActionsProps {
  /** Head sha the brief was generated for. */
  sha: string;
  stale: boolean;
  onRefresh: () => void;
}

/** Icon-only refresh control at the top-right and, when the PR moved on, the stale marker. */
export function BriefActions({ sha, stale, onRefresh }: BriefActionsProps) {
  const t = useTranslations("brief");
  return (
    <span style={s.actions}>
      {stale && <span style={s.stale}>{t("stale", { sha: shortSha(sha) })}</span>}
      <RefreshIconButton label={t("refresh")} onClick={onRefresh} />
    </span>
  );
}
