import { Button, CircularScore } from "@devdigest/ui";
import type { AgentColumn } from "@devdigest/shared";
import { useTranslations } from "next-intl";
import { formatMultiAgentCost } from "@/lib/utils/multiAgentEstimate";
import { RunBadge } from "../RunBadge";
import { s } from "./styles";
import { s as common } from "../styles";

interface AgentSummaryProps { column: AgentColumn; onTrace: () => void }

export function AgentSummary({ column, onTrace }: AgentSummaryProps) {
  const t = useTranslations("multiAgent");
  return <header style={s.card}>
    <div style={s.heading}>
      <h2 style={common.sectionTitle}>{column.agent_id ? column.agent_name : t("unavailableAgent")}</h2>
      <span aria-live="polite"><RunBadge value={column.status ?? "unavailable"} /></span>
    </div>
    <dl style={s.metrics}>
      <div style={s.metric}><dt style={common.label}>{t("scoreLabel")}</dt>
        <dd style={s.value}>{column.score == null ? t("unknown") : <CircularScore score={column.score} size={30} stroke={2.5} />}</dd>
      </div>
      <div style={s.metric}><dt style={common.label}>{t("durationLabel")}</dt>
        <dd style={s.value}>{column.duration_ms == null ? t("unknown") : t("durationValue", { value: (column.duration_ms / 1000).toFixed(1) })}</dd>
      </div>
      <div style={s.metric}><dt style={common.label}>{t("costLabel")}</dt><dd style={s.value}>{formatMultiAgentCost(column.cost_usd)}</dd></div>
    </dl>
    <p style={common.mono}>{column.provider ?? t("unknown")} / {column.model ?? t("unknown")}</p>
    {column.summary && <p style={common.subtitle}>{column.summary}</p>}
    <div style={s.heading}>
      <Button kind="secondary" size="sm" icon="ExternalLink" onClick={onTrace}>{t("trace")}</Button>
      <span style={common.muted}>{t("findings", { count: column.findings.length })}</span>
    </div>
  </header>;
}
