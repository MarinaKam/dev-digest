import type { PerformancePeriod } from '@devdigest/shared';

const DAY = 86_400_000;
export function presetPeriod(days: 1 | 7 | 30 | 90, now: Date): PerformancePeriod {
  const end = now.getTime();
  const midnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return { from: new Date(midnight - (days - 1) * DAY).toISOString(), to: new Date(end).toISOString(), timezone: 'UTC' };
}
function dateMidnight(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const time = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : null;
}
export function customPeriod(start: string, end: string, now: Date): PerformancePeriod | null {
  const from = dateMidnight(start);
  const last = dateMidnight(end);
  if (from === null || last === null || from > last || last > now.getTime() || last - from >= 366 * DAY) return null;
  const to = Math.min(last + DAY, now.getTime());
  if (from >= to) return null;
  return { from: new Date(from).toISOString(), to: new Date(to).toISOString(), timezone: 'UTC' };
}
function instant(value: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  if (dateMidnight(value.slice(0, 10)) === null) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}
export function urlPeriod(from: string | null, to: string | null, now: Date): PerformancePeriod | null {
  const start = from ? instant(from) : null;
  const end = to ? instant(to) : null;
  if (start === null || end === null || start >= end || start >= now.getTime() || end > now.getTime() + 300_000 || end - start > 366 * DAY) return null;
  return { from: new Date(start).toISOString(), to: new Date(end).toISOString(), timezone: 'UTC' };
}
export function performanceSearch(period: Pick<PerformancePeriod, 'from' | 'to'>): string {
  return new URLSearchParams({ from: period.from, to: period.to }).toString();
}
export function agentStatsHref(id: string, period: PerformancePeriod): string {
  return `/agents/${id}?tab=stats&${performanceSearch(period)}`;
}

/** Fixed UTC formatting keeps server/browser locale and timezone out of the label. */
export function formatPerformanceDate(value: string, full = false): string {
  const date = new Date(value);
  const month = new Intl.DateTimeFormat('en-US', { month: 'short', timeZone: 'UTC' }).format(date);
  const clock = date.toISOString().slice(11, 16);
  return full ? `${month} ${date.getUTCDate()}, ${date.getUTCFullYear()} ${clock}` : `${month} ${date.getUTCDate()}, ${clock}`;
}
export function appliedPreset(period: PerformancePeriod | null): number | null {
  if (!period) return null;
  return ([1, 7, 30, 90] as const).find((days) => presetPeriod(days, new Date(period.to)).from === period.from) ?? null;
}
export function periodDates(period: PerformancePeriod | null) {
  if (!period) return { start: '', end: '' };
  // Custom end dates are inclusive, whereas the persisted upper bound is exclusive.
  return { start: period.from.slice(0, 10), end: new Date(Date.parse(period.to) - 1).toISOString().slice(0, 10) };
}
