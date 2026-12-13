"use client";

import { useTranslations } from "next-intl";
import type { BlastView } from "../helpers";
import { s } from "./styles";

interface ViewToggleProps {
  view: BlastView;
  onChange: (view: BlastView) => void;
}

const VIEWS = ["tree", "graph"] as const satisfies readonly BlastView[];

export function ViewToggle({ view, onChange }: ViewToggleProps) {
  const t = useTranslations("blast");
  return (
    <fieldset aria-label={t("viewToggle")} style={s.group}>
      {VIEWS.map((v) => (
        <button key={v} type="button" aria-pressed={view === v} onClick={() => onChange(v)} style={s.button(view === v)}>
          {t(`view.${v}`)}
        </button>
      ))}
    </fieldset>
  );
}
