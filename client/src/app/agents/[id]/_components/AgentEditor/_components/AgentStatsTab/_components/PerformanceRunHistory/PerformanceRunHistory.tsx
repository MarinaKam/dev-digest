import { formatPerformanceDate } from '@/lib/agent-performance-period';
import { useState } from 'react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import type { PerformancePeriod, PerformanceRun } from '@devdigest/shared';
import { Button, Card, ErrorState, Skeleton } from '@devdigest/ui';
import { RunTraceDrawer } from '@/components/run-trace/RunTraceDrawer';
import { usePerformanceRuns } from '@/lib/hooks/agent-performance';
import { useQueryParams } from '@/lib/query-params';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { s } from './styles';

interface PerformanceRunHistoryProps { agentId: string; agentName?: string; period: PerformancePeriod }
export function PerformanceRunHistory({ agentId, agentName, period }: PerformanceRunHistoryProps) {
  const t = useTranslations('agentPerformance');
  const params = useQueryParams();
  const requested = Number(params.get('page') ?? 1);
  const page = Number.isSafeInteger(requested) && requested > 0 && requested <= 42_949_673 ? requested : 1;
  const query = usePerformanceRuns(agentId, period, page);
  const [selected, setSelected] = useState<PerformanceRun | null>(null);
  const data = query.isError ? undefined : query.data;
  return <section aria-label={t('history.title')}>
    <h2 style={s.title}>{t('history.title')}</h2>
    {query.isError && <ErrorState title={t('history.error')} onRetry={() => query.refetch()} />}
    {query.isPending && <div role="status" aria-label={t('loading')}><Skeleton height={80} /></div>}
    {data && <>
      <div style={s.header}><span style={s.note}>{t('history.total', { total: data.total, page })}</span>
        <div style={s.controls}><Button size="sm" disabled={page === 1 || query.isFetching} onClick={() => params.set('page', String(page - 1))}>{t('history.previous')}</Button>
          <Button size="sm" disabled={page * 50 >= data.total || query.isFetching} onClick={() => params.set('page', String(page + 1))}>{t('history.next')}</Button></div></div>
      {data.items.length === 0 ? <p style={s.note}>{t('history.empty')}</p> : <Card pad={false} style={s.card}>
        <table style={s.table} aria-label={t('history.title')}>
          <thead><tr>{(['ranAt', 'pr', 'tokens', 'cost', 'findings', 'source', 'status', 'trace'] as const).map((key) => <th key={key} scope="col" style={s.th}>{t(`history.${key}`)}</th>)}</tr></thead>
          <tbody>{data.items.map((run) => <tr key={run.run_id}>
            <td style={s.cell}><time dateTime={run.ran_at} title={run.ran_at}>{formatPerformanceDate(run.ran_at)}</time></td>
            <td style={s.cell}>{run.pr_id && run.repo_id && run.pr_number !== null ? <Link style={s.link} href={`/repos/${run.repo_id}/pulls/${run.pr_number}`}>#{run.pr_number}</Link> : run.pr_number !== null ? `#${run.pr_number}` : t('history.noPr')}</td>
            <td style={s.cell} className="mono">{run.tokens_in ?? '—'} / {run.tokens_out ?? '—'}</td>
            <td style={s.cell} className="mono">{formatMultiAgentCost(run.cost_usd)}</td>
            <td style={s.cell}>{run.findings_count ?? '—'}</td>
            <td style={s.cell}>{t(`sources.${run.source}`)}</td><td style={s.cell}>{t(`statuses.${run.status ?? 'unknown'}`)}</td>
            <td style={s.cell}>{run.trace_available ? <Button kind="ghost" size="sm" onClick={() => setSelected(run)}>{t('history.trace')}</Button> : <span style={s.note}>{t('history.unavailable')}</span>}</td>
          </tr>)}</tbody>
        </table>
      </Card>}
    </>}
    {selected && <RunTraceDrawer key={selected.run_id} runId={selected.run_id} prId={selected.pr_id} agentName={agentName} prNumber={selected.pr_number} onClose={() => setSelected(null)} />}
  </section>;
}
