import { formatPerformanceDate } from '@/lib/agent-performance-period';
import { Fragment, useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { AgentPerfRow, PerformancePeriod } from '@devdigest/shared';
import { Button, Card, Sparkline } from '@devdigest/ui';
import { useQueryParams } from '@/lib/query-params';
import { agentStatsHref } from '@/lib/agent-performance-period';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { SORT_COLUMNS, sortColumn, sortRows } from '../../helpers';
import { s } from './styles';

export function PerformanceTable({ agents, period }: { agents: AgentPerfRow[]; period: PerformancePeriod }) {
  const t = useTranslations('agentPerformance');
  const params = useQueryParams();
  const column = sortColumn(params.get('sort'));
  const ascending = params.get('direction') === 'asc';
  const [expanded, setExpanded] = useState<string | null>(null);
  const rows = sortRows(agents, column, ascending);
  return <Card pad={false} style={s.card}>
    <table style={s.table} aria-label={t('title')}>
      <thead><tr>{SORT_COLUMNS.map((key) => <th key={key} style={s.th} scope="col"
        aria-sort={column === key ? (ascending ? 'ascending' : 'descending') : 'none'}>
        <button type="button" style={s.sort} onClick={() => params.setMany({ sort: key, direction: column === key && !ascending ? 'asc' : 'desc' })}>
          {t(`table.${key}`)} {column === key ? (ascending ? '↑' : '↓') : ''}
        </button>
      </th>)}<th style={s.th} scope="col">{t('table.view')}</th></tr></thead>
      <tbody>{rows.map((row) => <PerformanceRow key={row.agent_id ?? 'orphan'} row={row} period={period}
        open={expanded === (row.agent_id ?? 'orphan')}
        onToggle={() => setExpanded(expanded === (row.agent_id ?? 'orphan') ? null : (row.agent_id ?? 'orphan'))} />)}</tbody>
    </table>
  </Card>;
}

function PerformanceRow({ row, period, open, onToggle }: {
  row: AgentPerfRow; period: PerformancePeriod; open: boolean; onToggle: () => void;
}) {
  const t = useTranslations('agentPerformance');
        const name = row.agent_id === null ? t('orphan') : row.agent_name;
        return <Fragment>
          <tr>
            <th scope="row" style={s.cell}>
              <Button kind="ghost" size="sm" icon={open ? 'ChevronDown' : 'ChevronRight'} aria-expanded={open}
                aria-label={t(open ? 'table.collapse' : 'table.expand', { agent: name })} onClick={onToggle}>{name}</Button>
            </th>
            <td style={s.cell} className="tnum">{row.runs}</td>
            <td style={s.cell} className="mono tnum">{formatMultiAgentCost(row.avg_cost_usd)}</td>
            <td style={s.cell} className="tnum">{row.avg_latency_ms === null ? '—' : `${(row.avg_latency_ms / 1000).toFixed(1)}s`}</td>
            <td style={s.cell}><div>{row.accept_rate === null ? '—' : `${Math.round(row.accept_rate * 100)}%`} · {t('decisions', { accepted: row.accepted, count: row.decisions })}</div>
              {row.decisions < 20 && <span style={s.sample}>{t(row.decisions === 0 ? 'noDecisions' : 'smallSample')}</span>}</td>
            <td style={s.cell}><time dateTime={row.last_run_at ?? undefined} title={row.last_run_at ?? undefined}>{row.last_run_at ? formatPerformanceDate(row.last_run_at) : '—'}</time></td>
            <td style={s.cell}>{row.agent_id ? <Link style={s.link} href={agentStatsHref(row.agent_id, period)}>{t('table.view')}</Link>
              : <span title={t('orphanReason')}><Button size="sm" disabled aria-label={t('orphanReason')}>{t('table.view')}</Button></span>}</td>
          </tr>
          {open && <tr><td colSpan={7} style={s.expanded}>
            <p style={s.note}>{t('trend', { count: row.trend.length })}</p>
            <div style={s.trend}><span aria-hidden="true"><Sparkline data={row.trend} w={160} h={28} /></span><span className="mono">{row.trend.join(' · ') || '—'}</span></div>
            <p style={s.note}>{t('costCoverage', { count: row.coverage.cost_runs, missing: row.coverage.missing_cost_runs })} · {t('durationCoverage', { count: row.coverage.duration_runs })}</p>
            <p style={s.note}>{t('localFindings', { count: row.findings_total })} · {t('decisionDetails', { pending: row.pending, invalid: row.invalid_decisions })}</p>
            <p style={s.note}>{t('sourceCoverage', { local: row.coverage.local_runs, ci: row.coverage.ci_runs })}</p>
          </td></tr>}
        </Fragment>;

}
