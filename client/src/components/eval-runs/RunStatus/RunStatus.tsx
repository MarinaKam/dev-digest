import { useTranslations } from "next-intl";
import type { EvalRunStatus } from "@devdigest/shared";
import { Icon } from "@devdigest/ui";

export interface RunStatusProps {
  status: EvalRunStatus;
}

const ICONS = {
  running: Icon.RefreshCw,
  done: Icon.CheckCircle,
  partial: Icon.AlertTriangle,
  failed: Icon.XCircle,
} as const;

const COLORS: Record<EvalRunStatus, string> = {
  running: "var(--accent)",
  done: "var(--text-primary)",
  partial: "var(--text-secondary)",
  failed: "var(--crit)",
};

const STYLE = { display: "inline-flex", alignItems: "center", gap: 6 } as const;

/** A run status as an icon and a word, so colour is never the only signal. */
export function RunStatus({ status }: RunStatusProps) {
  const t = useTranslations("eval.runStatus");
  const StatusIcon = ICONS[status];
  return (
    <span style={{ ...STYLE, color: COLORS[status] }}>
      <StatusIcon size={13} aria-hidden />
      {t(status)}
    </span>
  );
}
