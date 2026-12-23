import { useTranslations } from 'next-intl';
import type { AgentStats } from '@devdigest/shared';
import { Card } from '@devdigest/ui';
import { PerformanceBar } from '@/components/agent-performance/PerformanceBar';
import { s } from './styles';

export function FindingsBreakdown({ stats }: { stats: AgentStats }) {
  const t = useTranslations('agentPerformance');
  return <section>
    <div style={s.grid}>
      {(['severity', 'category'] as const).map((kind) => <Card key={kind}>
        <h3 style={s.title}>{t(kind)}</h3>
        <ul style={s.list}>{Object.entries(stats[`findings_by_${kind}`]).map(([label, count]) => <li key={label}>
          <PerformanceBar label={t(`findingLabels.${label}`)} value={count} max={Math.max(1, stats.findings_total)} suffix={String(count)} />
        </li>)}</ul>
      </Card>)}
    </div>
    <p style={s.note}>{t('ciDetail')}</p>
  </section>;
}
