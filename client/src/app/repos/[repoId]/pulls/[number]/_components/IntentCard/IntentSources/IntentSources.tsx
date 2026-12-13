"use client";

import { useTranslations } from "next-intl";
import type { IntentSource } from "@devdigest/shared";
import { s } from "../styles";

interface IntentSourcesProps {
  sources: IntentSource[];
}

export function IntentSources({ sources }: IntentSourcesProps) {
  const t = useTranslations("prReview");
  if (sources.length === 0) return null;
  return (
    <div style={s.sources}>
      <span>{t("intent.sources")}</span>
      {sources.map((source) => {
        const unavailable = source.status === "unavailable";
        return (
          <span
            key={`${source.kind}:${source.ref}`}
            style={unavailable ? s.sourceUnavailable : s.sourceUsed}
            title={unavailable ? (source.reason ?? t("intent.sourceUnavailable")) : undefined}
          >
            {source.ref}
          </span>
        );
      })}
    </div>
  );
}
