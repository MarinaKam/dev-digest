import { useTranslations } from "next-intl";
import type { ConventionStatus } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

export interface ConventionsToolbarProps {
  pending: number;
  accepted: number;
  total: number;
  onSetAll: (from: ConventionStatus, to: ConventionStatus) => void;
  onCreate: () => void;
}

/** Accept all / deselect all, the accepted count and "Create skill". */
export function ConventionsToolbar({ pending, accepted, total, onSetAll, onCreate }: ConventionsToolbarProps) {
  const t = useTranslations("conventions");
  return (
    <div style={s.toolbar}>
      {pending > 0 ? (
        <Button kind="ghost" size="sm" icon="Check" onClick={() => onSetAll("pending", "accepted")}>
          {t("page.acceptAll")}
        </Button>
      ) : (
        <Button kind="ghost" size="sm" icon="X" onClick={() => onSetAll("accepted", "pending")}>
          {t("page.deselectAll")}
        </Button>
      )}
      <span style={s.count}>{t("page.acceptedCount", { accepted, total })}</span>
      <div style={s.toolbarEnd}>
        <Button kind="primary" size="sm" icon="Sparkles" disabled={accepted === 0} onClick={onCreate}>
          {t("page.createSkill")}
        </Button>
      </div>
    </div>
  );
}
