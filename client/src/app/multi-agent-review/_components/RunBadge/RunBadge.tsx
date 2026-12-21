import { Badge, SEV } from "@devdigest/ui";
import type { ConflictTake } from "@devdigest/shared";
import { useTranslations } from "next-intl";

interface RunBadgeProps { value: ConflictTake["verdict"] | "done" }

const STATUS = {
  running: { color: "var(--accent-text)", bg: "var(--accent-bg)" },
  done: { color: "var(--ok)", bg: "var(--ok-bg)" },
  failed: { color: "var(--crit)", bg: "var(--crit-bg)" },
  cancelled: { color: "var(--warn)", bg: "var(--warn-bg)" },
  unavailable: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
  ignored: { color: "var(--text-muted)", bg: "var(--bg-hover)" },
};

export function RunBadge({ value }: RunBadgeProps) {
  const t = useTranslations("multiAgent");
  if (value === "CRITICAL" || value === "WARNING" || value === "SUGGESTION") {
    const severity = SEV[value];
    return <Badge color={severity.c} bg={severity.bg} icon={severity.icon}>{t(value)}</Badge>;
  }
  return <Badge {...STATUS[value]} dot>{t(value)}</Badge>;
}
