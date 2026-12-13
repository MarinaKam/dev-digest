"use client";

import { useTranslations } from "next-intl";
import { s } from "./styles";

interface OrderToggleProps {
  smart: boolean;
  onChange: (smart: boolean) => void;
}

export function OrderToggle({ smart, onChange }: OrderToggleProps) {
  const t = useTranslations("prReview");
  return (
    <fieldset aria-label={t("smartDiff.orderLabel")} style={s.group}>
      <button type="button" aria-pressed={smart} onClick={() => onChange(true)} style={s.button(smart)}>
        {t("smartDiff.smartOrder")}
      </button>
      <button type="button" aria-pressed={!smart} onClick={() => onChange(false)} style={s.button(!smart)}>
        {t("smartDiff.originalOrder")}
      </button>
    </fieldset>
  );
}
