import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PerformancePeriodQuery, PerformanceHistoryQuery } from '@devdigest/shared';

describe('performance contracts', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-22T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());
  it('AC-2 accepts real dates, normalizes offsets and clamps only a small future end', () => {
    const parsed = PerformancePeriodQuery.parse({ from: '2026-12-21T10:00:00+02:00', to: '2026-12-22T12:05:00Z' });
    // Clock tolerance must not extend the selected population into the future.
    expect(parsed).toEqual({ from: '2026-12-21T08:00:00.000Z', to: '2026-12-22T12:00:00.000Z' });
    for (const [from, to] of [
      ['2026-02-30T00:00:00Z', '2026-03-01T00:00:00Z'],
      ['2026-01-01', '2026-12-22T00:00:00Z'],
      ['2025-01-01T00:00:00Z', '2026-12-22T00:00:00Z'],
      ['2026-12-22T13:00:00Z', '2026-12-22T14:00:00Z'],
      ['2026-12-22T00:00:00Z', '2026-12-22T12:05:01Z'],
      ['2026-12-22T00:00:00Z', '2026-12-22T00:00:00Z'],
    ]) {
      // Invalid, reversed, oversized and future ranges are rejected at the API boundary.
      expect(PerformancePeriodQuery.safeParse({ from, to }).success).toBe(false);
    }
    // A leap date is a real date and history defaults to the first page.
    expect(PerformanceHistoryQuery.parse({ from: '2024-02-29T00:00:00Z', to: '2024-03-01T00:00:00Z' }).page).toBe(1);
  });
  it('AC-7 shares identical server and client contracts', () => {
    for (const path of ['index.ts', 'contracts/agent-performance.ts', 'contracts/productionize.ts', 'contracts/observability.ts']) {
      // Both API consumers must validate exactly the same shape.
      expect(readFileSync(`src/vendor/shared/${path}`, 'utf8')).toBe(readFileSync(`../client/src/vendor/shared/${path}`, 'utf8'));
    }
  });
});
