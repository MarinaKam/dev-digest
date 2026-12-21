import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { CiRun } from "@devdigest/shared";
import { formatCost } from "@/lib/onboarding";

const COLUMNS = ["pr", "repo", "agent", "verdict", "findings", "cost", "duration", "sha", "job"] as const;
const CELL = { padding: "12px 16px", borderBottom: "1px solid var(--border)", textAlign: "left", whiteSpace: "nowrap" } as const;
const COLORS = { approve: "var(--ok)", request_changes: "var(--crit)", comment: "var(--text-muted)" };
interface RunsTableProps { runs: CiRun[] }
export function RunsTable({ runs }: RunsTableProps) {
  const t = useTranslations("ci");
  return <div style={{ overflowX: "auto", border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)" }}>
    <table aria-label={t("runsTitle")} style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead style={{ background: "var(--bg-surface)", color: "var(--text-muted)", fontSize: 12 }}>
        <tr>{COLUMNS.map((key) => <th key={key} scope="col" style={CELL}>{t(`columns.${key}`)}</th>)}</tr>
      </thead>
      <tbody>{runs.map((run) => <tr key={run.id}>
        <td style={CELL}><span className="mono">#{run.pr_number}</span></td>
        <td style={CELL}><span style={{ fontWeight: 600 }}>{run.repo}</span></td>
        <td style={CELL}>{run.agent ?? t("unknown")}</td>
        <td style={CELL}>{run.verdict ? <Badge color={COLORS[run.verdict]} dot>{t(`verdicts.${run.verdict}`)}</Badge> : t("unknown")}</td>
        <td style={CELL}><span className="tnum">{run.findings_count ?? t("unknown")}</span></td>
        <td style={CELL}><span className="mono">{run.cost_usd === null ? t("unknown") : formatCost(run.cost_usd)}</span></td>
        <td style={CELL}><span className="tnum">{run.duration_s == null ? t("unknown") : t("seconds", { value: run.duration_s.toFixed(1) })}</span></td>
        <td style={CELL}><code title={run.reviewed_sha}>{run.reviewed_sha.slice(0, 8)}</code></td>
        <td style={CELL}>{run.actions_job_url ? <a href={run.actions_job_url} target="_blank" rel="noreferrer" style={{ color: "var(--accent)" }}>{t("actions")}</a> : t("unknown")}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
