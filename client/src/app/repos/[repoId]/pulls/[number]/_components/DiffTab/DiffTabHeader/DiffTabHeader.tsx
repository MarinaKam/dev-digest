"use client";

import { useTranslations } from "next-intl";
import { Button, SectionLabel } from "@devdigest/ui";
import { OrderToggle } from "../OrderToggle";
import type { diffTotals } from "../helpers";
import { s } from "./styles";

type DiffTotals = ReturnType<typeof diffTotals>;

interface DiffTabHeaderProps {
  totals: DiffTotals;
  smart: boolean;
  onChangeOrder: (smart: boolean) => void;
  /** Comments + current findings; the hide/show button shows only when > 0. */
  markerCount: number;
  show: boolean;
  onToggleShow: () => void;
  reviewed: boolean;
}

export function DiffTabHeader({
  totals,
  smart,
  onChangeOrder,
  markerCount,
  show,
  onToggleShow,
  reviewed,
}: DiffTabHeaderProps) {
  const t = useTranslations("prReview");
  return (
    <div style={s.wrap}>
      <SectionLabel icon="Code">{t("smartDiff.title")}</SectionLabel>
      <div style={s.row}>
        <span style={s.summary}>
          {t("smartDiff.summary", { count: totals.count })} ·{" "}
          <span className="mono" style={s.add}>
            +{totals.additions}
          </span>{" "}
          <span className="mono" style={s.del}>
            −{totals.deletions}
          </span>
        </span>
        <div style={s.right}>
          {markerCount > 0 && (
            <Button kind="ghost" size="sm" icon={show ? "EyeOff" : "Eye"} onClick={onToggleShow}>
              {t(show ? "detail.hideComments" : "detail.showComments", { count: markerCount })}
            </Button>
          )}
          <OrderToggle smart={smart} onChange={onChangeOrder} />
        </div>
      </div>
      {!reviewed && <div style={s.note}>{t("smartDiff.noReviewYet")}</div>}
    </div>
  );
}
