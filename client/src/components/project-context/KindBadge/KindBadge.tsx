import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { ContextDocKind } from "@devdigest/shared";

/** The colour of each document kind: a CSS variable, tinted with `color-mix` for the background. */
const KIND_COLORS: Record<ContextDocKind, string> = {
  specs: "var(--accent)",
  docs: "var(--info)",
  insights: "var(--ok)",
};

const TINT_PERCENT = 14;

export interface KindBadgeProps {
  kind: ContextDocKind;
}

/** A document's kind in its own colour on a faint tint of it. */
export function KindBadge({ kind }: KindBadgeProps) {
  const t = useTranslations("context");
  const color = KIND_COLORS[kind];
  return (
    <Badge color={color} bg={`color-mix(in srgb, ${color} ${TINT_PERCENT}%, transparent)`}>
      {t(`kind.${kind}`)}
    </Badge>
  );
}
