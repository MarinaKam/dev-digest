import { useTranslations } from 'next-intl';
import type { PerfCostSegment } from '@devdigest/shared';
import { Card } from '@devdigest/ui';
import { formatMultiAgentCost } from '@/lib/utils/multiAgentEstimate';
import { PerformanceBar } from '@/components/agent-performance/PerformanceBar';
import { s } from './styles';

export function CostBreakdown({ title, segments }: { title: string; segments: PerfCostSegment[] }) {
  const t = useTranslations('agentPerformance');
  const max = Math.max(...segments.map((segment) => segment.value), 0.000001);
  return <Card style={{ minWidth: 0 }}>
    <h3 style={s.title}>{title}</h3>
    {segments.length === 0 ? <p style={s.muted}>{t('noCost')}</p> : <ul style={s.legend}>
      {[...segments].sort((a, b) => b.value - a.value).map((segment) => <li key={segment.key} title={segment.label}>
        <PerformanceBar label={segment.key === 'orphan' ? t('orphan') : segment.label} value={segment.value} max={max}
          suffix={formatMultiAgentCost(segment.value)} />
      </li>)}
    </ul>}
  </Card>;
}
