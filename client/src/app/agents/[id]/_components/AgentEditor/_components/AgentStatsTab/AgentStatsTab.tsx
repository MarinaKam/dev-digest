"use client";

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button, EmptyState, ErrorState, MetricCard, Skeleton } from '@devdigest/ui';
import { PerformancePeriod } from '@/components/agent-performance/PerformancePeriod';
import { useAgentStats, usePerformancePeriod } from '@/lib/hooks/agent-performance';
import { performanceSearch } from '@/lib/agent-performance-period';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { FindingsBreakdown } from './_components/FindingsBreakdown';
import { PerformanceRunHistory } from './_components/PerformanceRunHistory';
import { s } from './styles';

export function AgentStatsTab({ agentId }: { agentId: string }) {
  const t = useTranslations('agentPerformance');
  const { period, apply, resolving } = usePerformancePeriod();
  const query = useAgentStats(agentId, period);
  const data = query.isError ? undefined : query.data;
  return <div style={s.root}>
    <div style={s.header}>
      <Link style={s.link} href={period ? `/agent-performance?${performanceSearch(period)}` : '/agent-performance'}>{t('back')}</Link>
      <Button size="sm" icon="RefreshCw" disabled={!period || query.isFetching} onClick={() => query.refetch()}>{t('refresh')}</Button>
    </div>
    {resolving ? <Skeleton height={80} /> : <PerformancePeriod period={period} onApply={apply} />}
    {period && query.isError && <ErrorState title={t('loadError')} onRetry={() => query.refetch()} />}
    {period && query.isPending && <div role="status" aria-label={t('loading')}><Skeleton height={100} /></div>}
    {period && data && <>
      <div style={s.metrics}>
        <MetricCard label={t('summary.totalRuns')} value={<span style={s.metricValue}>{data.runs}</span>} />
        <MetricCard label={t('summary.avgCost')} value={<span style={s.metricValue}>{formatMultiAgentCost(data.avg_cost_usd)}</span>} />
        <MetricCard label={t('summary.avgDuration')} value={<span style={s.metricValue}>{data.avg_latency_ms === null ? '—' : `${(data.avg_latency_ms / 1000).toFixed(1)}s`}</span>} />
        <MetricCard label={t('table.accept_rate')} value={<span style={s.metricValue}>{data.accept_rate === null ? '—' : `${Math.round(data.accept_rate * 100)}%`}</span>} />
      </div>
      <div style={s.disclosures}>
        <p style={s.note}>{t('costCoverage', { count: data.coverage.cost_runs, missing: data.coverage.missing_cost_runs })} · {t('durationCoverage', { count: data.coverage.duration_runs })}</p>
        <p style={s.note}>{t('decisions', { accepted: data.accepted, count: data.decisions })} · {t('localFindings', { count: data.findings_total })}
          {data.decisions < 20 && <strong style={s.sample}> · {t(data.decisions === 0 ? 'noDecisions' : 'smallSample')}</strong>}</p>
        <p style={s.note}>{t('decisionDetails', { pending: data.pending, invalid: data.invalid_decisions })}</p>
        <p style={s.note}>{t('sourceCoverage', { local: data.coverage.local_runs, ci: data.coverage.ci_runs })}</p>
        <p style={s.note}>{t('costBasis')}</p>
      </div>
      {data.runs === 0 && <EmptyState icon="Activity" title={t('noRuns')} body={t('noRunsHint')} />}
      <FindingsBreakdown stats={data} />
    </>}
    {period && <PerformanceRunHistory key={`${agentId}:${period.from}:${period.to}`} agentId={agentId} period={period} agentName={data?.agent_name} />}
  </div>;
}
