"use client";

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import type { PerformancePeriod as Period } from '@devdigest/shared';
import { Button } from '@devdigest/ui';
import { appliedPreset, customPeriod, formatPerformanceDate, periodDates, presetPeriod } from '@/lib/agent-performance-period';
import { s } from './styles';

interface PerformancePeriodProps { period: Period | null; onApply: (period: Period) => void; disabled?: boolean }
export function PerformancePeriod({ period, onApply, disabled = false }: PerformancePeriodProps) {
  const t = useTranslations('agentPerformance');
  const [editing, setEditing] = useState(false);
  const [dates, setDates] = useState({ start: '', end: '' });
  const selected = appliedPreset(period);
  const candidate = customPeriod(dates.start, dates.end, new Date());
  return (
    <div style={s.root}>
      <div style={s.controls}>
        <span style={s.label}>{t('period.utc')}</span>
        {([1, 7, 30, 90] as const).map((days) => (
          <Button key={days} size="sm" aria-pressed={selected === days} kind={selected === days ? "primary" : "secondary"} disabled={disabled} onClick={() => { onApply(presetPeriod(days, new Date())); setEditing(false); }}>
            {t('period.days', { days })}
          </Button>
        ))}
        <Button size="sm" icon="Calendar" disabled={disabled} aria-expanded={editing} aria-pressed={!!period && selected === null} kind={period && selected === null ? "primary" : "secondary"} onClick={() => { setDates(periodDates(period)); setEditing(true); }}>{t('period.custom')}</Button>
      </div>
      {period ? <div style={s.label}><time dateTime={period.from} title={period.from}>{formatPerformanceDate(period.from, true)}</time> {t('period.to')} <time dateTime={period.to} title={period.to}>{formatPerformanceDate(period.to, true)}</time> UTC</div> : <p role="alert">{t('period.invalid')}</p>}
      {editing && <fieldset style={s.editor} disabled={disabled}>
        <legend>{t('period.custom')}</legend>
        <label style={s.field}>{t('period.start')}<input style={s.input} type="date" value={dates.start} onChange={(e) => setDates({ ...dates, start: e.target.value })} /></label>
        <label style={s.field}>{t('period.end')}<input style={s.input} type="date" value={dates.end} onChange={(e) => setDates({ ...dates, end: e.target.value })} /></label>
        <Button size="sm" kind="primary" disabled={!candidate || disabled} onClick={() => { if (candidate) { onApply(candidate); setEditing(false); } }}>{t('period.apply')}</Button>
        <Button size="sm" disabled={disabled} onClick={() => setEditing(false)}>{t('period.cancel')}</Button>
        {!candidate && <span role="status" style={s.label}>{t('period.invalid')}</span>}
      </fieldset>}
    </div>
  );
}
