"use client";

import { useTranslations } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import { Icon, type IconName } from "@devdigest/ui";
import { type BlastStats, blastStats } from "./helpers";
import { s } from "./styles";

interface BlastSummaryProps {
  blast: BlastRadius;
}

const CHIPS = [
  { key: "symbols", icon: "Code" },
  { key: "callers", icon: "CornerDownRight" },
  { key: "endpoints", icon: "Globe" },
  { key: "crons", icon: "Clock" },
] as const satisfies ReadonlyArray<{ key: keyof BlastStats; icon: IconName }>;

export function BlastSummary({ blast }: BlastSummaryProps) {
  const t = useTranslations("blast");
  const stats = blastStats(blast);
  const cap = blast.limits.max_callers_per_symbol;

  return (
    <div style={s.chips}>
        {CHIPS.map(({ key, icon }) => {
          const I = Icon[icon];
          return (
            <span
              key={key}
              style={s.chip}
              title={key === "callers" && cap > 0 ? t("limits", { count: cap }) : undefined}
            >
              <I size={13} style={s.icon} />
              <strong style={s.count}>{stats[key]}</strong>
              <span>{t(`stat.${key}`, { count: stats[key] })}</span>
            </span>
          );
        })}
    </div>
  );
}
