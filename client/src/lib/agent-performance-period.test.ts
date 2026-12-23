import { describe, expect, it } from 'vitest';
import { customPeriod, presetPeriod, urlPeriod } from './agent-performance-period';

describe('UTC periods', () => {
  const now = new Date('2026-12-22T12:00:00Z');
  it('AC-2 defines calendar presets and inclusive custom end dates', () => {
    // Thirty days includes today, regardless of the browser timezone.
    expect(presetPeriod(30, now)).toMatchObject({ from: '2026-11-23T00:00:00.000Z', to: now.toISOString() });
    expect(presetPeriod(1, now).from).toBe('2026-12-22T00:00:00.000Z');
    expect(customPeriod('2024-02-29', '2024-02-29', now)).toMatchObject({ from: '2024-02-29T00:00:00.000Z', to: '2024-03-01T00:00:00.000Z' });
    expect(customPeriod('2026-12-22', '2026-12-22', now)?.to).toBe(now.toISOString());
  });
  it('AC-2 rejects malformed dates and retains URL instants on reload', () => {
    for (const [from, to] of [['2026-02-30', '2026-03-01'], ['2026-12-23', '2026-12-23'], ['2026-12-22', '2026-12-21'], ['2025-01-01', '2026-12-22']] as const) {
      // Invalid custom ranges cannot trigger a query.
      expect(customPeriod(from, to, now)).toBeNull();
    }
    const period = presetPeriod(30, now);
    // Reloading later must retain the captured bounds, not slide the window.
    expect(urlPeriod(period.from, period.to, new Date('2026-12-23T12:00:00Z'))).toEqual(period);
    expect(urlPeriod('2026-02-30T00:00:00Z', period.to, now)).toBeNull();
  });
});
