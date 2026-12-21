import { Icon } from "@devdigest/ui";
import { useTranslations } from "next-intl";
import { s, segment } from "./styles";

interface ViewToggleProps { tabs: boolean; onChange: (view: "columns" | "tabs") => void }

export function ViewToggle({ tabs, onChange }: ViewToggleProps) {
  const t = useTranslations("multiAgent");
  return <fieldset aria-label={t("viewLabel")} style={s.group}>
    <button type="button" aria-pressed={!tabs} style={segment(!tabs)} onClick={() => onChange("columns")}>
      <Icon.PanelRight size={14} />{t("columns")}
    </button>
    <button type="button" aria-pressed={tabs} style={segment(tabs)} onClick={() => onChange("tabs")}>
      <Icon.ListChecks size={14} />{t("tabs")}
    </button>
  </fieldset>;
}
