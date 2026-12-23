import { useTranslations } from 'next-intl';
import type { PerfCostSegment } from '@devdigest/shared';
import { BarRow, Card } from '@devdigest/ui';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { s, COLORS } from './styles';

export function CostBreakdown({ title, segments }: { title: string; segments: PerfCostSegment[] }) {
  const t = useTranslations('agentPerformance');
  const max = Math.max(...segments.map((segment) => segment.value), 0.000001);
  return <Card>
    <h3 style={s.title}>{title}</h3>
    {segments.length === 0 ? <p style={s.muted}>{t('noCost')}</p> : <ul style={s.legend}>
      {segments.map((segment, index) => <li key={segment.key}>
        <BarRow label={segment.key === 'orphan' ? t('orphan') : segment.label} value={segment.value} max={max}
          color={COLORS[index % COLORS.length]} suffix={formatMultiAgentCost(segment.value)} />
      </li>)}
    </ul>}
  </Card>;
}
