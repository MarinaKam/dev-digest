import { useTranslations } from 'next-intl';
import type { AgentPerf } from '@devdigest/shared';
import { MetricCard } from '@devdigest/ui';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { s } from './styles';

export function PerformanceSummary({ summary }: { summary: AgentPerf['summary'] }) {
  const t = useTranslations('agentPerformance');
  return <div style={s.grid}>
    <div style={s.tile}><MetricCard label={t('summary.totalRuns')} value={summary.runs} />
      <p style={s.note}>{t('sourceCoverage', { local: summary.coverage.local_runs, ci: summary.coverage.ci_runs })}</p></div>
    <div style={s.tile}><MetricCard label={t('summary.totalCost')} value={formatMultiAgentCost(summary.total_cost_usd)} />
      <p style={s.note}>{t('costCoverage', { count: summary.coverage.cost_runs, missing: summary.coverage.missing_cost_runs })}</p></div>
    <div style={s.tile}><MetricCard label={t('summary.avgAcceptRate')} value={summary.avg_accept_rate === null ? '—' : `${Math.round(summary.avg_accept_rate * 100)}%`} />
      <div style={s.note}>
        <div>{t('decisions', { accepted: summary.accepted, count: summary.decisions })}</div>
        {summary.decisions < 20 && <strong style={s.sample}>{t(summary.decisions === 0 ? 'noDecisions' : 'smallSample')}</strong>}
        <div>{t('localFindings', { count: summary.findings_total })}</div>
        <div>{t('decisionDetails', { pending: summary.pending, invalid: summary.invalid_decisions })}</div>
      </div></div>
    <div style={s.tile}><MetricCard label={t('summary.mostActive')} value={<span style={s.name}>{summary.most_active_agent ?? '—'}</span>} />
      <p style={s.note}>{t('runCount', { count: summary.most_active_runs })}</p></div>
  </div>;
}
