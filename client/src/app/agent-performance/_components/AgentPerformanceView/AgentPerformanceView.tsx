"use client";

import { useTranslations } from 'next-intl';
import { Button, EmptyState, ErrorState, Skeleton } from '@devdigest/ui';
import { AppShell } from '@/components/app-shell';
import { PerformancePeriod } from '@/components/agent-performance/PerformancePeriod';
import { useAgentPerformance, usePerformancePeriod } from '@/lib/hooks/agent-performance';
import { PerformanceSummary } from './_components/PerformanceSummary';
import { PerformanceTable } from './_components/PerformanceTable';
import { CostBreakdown } from './_components/CostBreakdown';
import { s } from './styles';

export function AgentPerformanceView() {
  const t = useTranslations('agentPerformance');
  const { period, apply, resolving } = usePerformancePeriod();
  const query = useAgentPerformance(period);
  const data = query.isError ? undefined : query.data;
  return <AppShell crumb={[{ label: t('title') }]}>
    <div style={s.page}>
      <header style={s.header}>
        <div><h1 style={s.title}>{t('title')}</h1><p style={s.muted}>{t('subtitle')}</p></div>
        <Button size="sm" icon="RefreshCw" disabled={!period || query.isFetching} onClick={() => query.refetch()}>{t('refresh')}</Button>
      </header>
      {resolving ? <Skeleton height={80} /> : <PerformancePeriod period={period} onApply={apply} />}
      {period && query.isError && <ErrorState title={t('loadError')} onRetry={() => query.refetch()} />}
      {period && query.isPending && <div role="status" aria-label={t('loading')}><Skeleton height={120} /></div>}
      {period && data && <>
        <PerformanceSummary summary={data.summary} />
        {data.agents.length === 0 && <EmptyState icon="Activity" title={t('noAgents')} />}
        {data.agents.length > 0 && data.summary.runs === 0 && <EmptyState icon="Activity" title={t('noRuns')} body={t('noRunsHint')} />}
        {data.agents.length > 0 && <PerformanceTable agents={data.agents} period={period} />}
        <section aria-label={t('costBreakdown')}>
          <h2 style={s.sectionTitle}>{t('costBreakdown')}</h2>
          <div style={s.costs}>
            <CostBreakdown title={t('costByAgent')} segments={data.cost_by_agent} />
            <CostBreakdown title={t('costByModel')} segments={data.cost_by_model} />
          </div>
          <p style={s.disclaimer}>{t('costBasis')}</p><p style={s.muted}>{t('rounding')}</p>
        </section>
      </>}
    </div>
  </AppShell>;
}
