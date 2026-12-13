import { useTranslations } from "next-intl";
import type { ConventionStatus } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { s } from "./styles";

export interface StatusActionsProps {
  status: ConventionStatus;
  busy?: boolean;
  onStatus: (status: ConventionStatus) => void;
}

interface MarkProps {
  /** The status this button sets. */
  mark: "accepted" | "rejected";
  status: ConventionStatus;
  busy?: boolean;
  onStatus: (status: ConventionStatus) => void;
}

const MARKED_KIND = { accepted: "primary", rejected: "danger" } as const;
const UNMARKED_KIND = { accepted: "secondary", rejected: "ghost" } as const;
const MARKED_ICON = { accepted: "Check", rejected: "X" } as const;
const UNMARKED_ICON = { accepted: "Plus", rejected: "X" } as const;
const MARKED_LABEL = { accepted: "card.accepted", rejected: "card.rejected" } as const;
const UNMARKED_LABEL = { accepted: "card.accept", rejected: "card.reject" } as const;

/** Accept or Reject; once set, the button shows the mark and a click undoes it (back to undecided). */
function MarkButton({ mark, status, busy, onStatus }: MarkProps) {
  const t = useTranslations("conventions");
  const marked = status === mark;
  return (
    <Button
      kind={marked ? MARKED_KIND[mark] : UNMARKED_KIND[mark]}
      size="sm"
      icon={marked ? MARKED_ICON[mark] : UNMARKED_ICON[mark]}
      full
      disabled={busy}
      title={marked ? t("card.undo") : undefined}
      onClick={() => onStatus(marked ? "pending" : mark)}
    >
      {t(marked ? MARKED_LABEL[mark] : UNMARKED_LABEL[mark])}
    </Button>
  );
}

/** The Accept / Reject column of a convention card. */
export function StatusActions({ status, busy, onStatus }: StatusActionsProps) {
  return (
    <div style={s.actions}>
      <MarkButton mark="accepted" status={status} busy={busy} onStatus={onStatus} />
      <MarkButton mark="rejected" status={status} busy={busy} onStatus={onStatus} />
    </div>
  );
}
