import { useFormatter, useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatCost } from "@/lib/onboarding";

interface CiRunHistoryProps { runs: CiRun[] }
const CELL = { padding: "10px 12px", textAlign: "left", borderBottom: "1px solid var(--border)", whiteSpace: "nowrap" } as const;
const COLUMNS = ["pr", "repo", "verdict", "findings", "cost"] as const;
export function CiRunHistory({ runs }: CiRunHistoryProps) {
  const t = useTranslations("ci");
  const format = useFormatter();
  return <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 8 }}>
    <table aria-label={t("history")} style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
      <thead style={{ background: "var(--bg-elevated)", color: "var(--text-muted)" }}><tr>
        <th scope="col" style={CELL}>{t("runs.table.timestamp")}</th>
        {COLUMNS.map((column) => <th key={column} scope="col" style={CELL}>{t(`columns.${column}`)}</th>)}
        <th scope="col" style={CELL}>{t("columns.job")}</th>
      </tr></thead>
      <tbody>{runs.map((run) => <tr key={run.id}>
        <td style={CELL}>{run.ran_at ? format.dateTime(new Date(run.ran_at), { dateStyle: "short", timeStyle: "short" }) : t("unknown")}</td>
        <td style={CELL}>#{run.pr_number}</td><td style={CELL}>{run.repo}</td>
        <td style={CELL}>{run.verdict ? <Badge color={run.verdict === "request_changes" ? "var(--crit)" : "var(--ok)"}>{t(`verdicts.${run.verdict}`)}</Badge> : t("unknown")}</td>
        <td style={CELL}>{run.findings_count ?? t("unknown")}</td>
        <td style={CELL}>{run.cost_usd === null ? t("unknown") : formatCost(run.cost_usd)}</td>
        <td style={CELL}>{run.actions_job_url ? <a href={run.actions_job_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{t("actions")}</a> : t("unknown")}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
