import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import messages from '../../../../messages/en/agentPerformance.json';
import { PerformancePeriod } from './PerformancePeriod';
import { PERFORMANCE_PERIOD } from '@/test/fixtures/agent-performance';

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T12:00:00Z')); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
describe('PerformancePeriod', () => {
  it('AC-2 applies validated dates, cancels drafts and respects disabled controls', () => {
    const apply = vi.fn();
    const view = (disabled = false) => <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
      <PerformancePeriod period={PERFORMANCE_PERIOD} onApply={apply} disabled={disabled} />
    </NextIntlClientProvider>;
    const { rerender } = render(view());
    fireEvent.click(screen.getByRole('button', { name: 'Custom dates' }));
    // Inclusive fields reconstruct the applied exclusive interval.
    expect(screen.getByLabelText('Start date (UTC)')).toHaveValue('2026-01-01');
    expect(screen.getByLabelText('End date (UTC)')).toHaveValue('2026-01-31');
    fireEvent.change(screen.getByLabelText('Start date (UTC)'), { target: { value: '' } });
    // An incomplete draft cannot be submitted.
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Start date (UTC)'), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText('End date (UTC)'), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // Cancelling leaves the applied interval untouched.
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Custom dates' }));
    fireEvent.change(screen.getByLabelText('Start date (UTC)'), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText('End date (UTC)'), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    // Today's custom end uses the captured clock, not tomorrow midnight.
    expect(apply).toHaveBeenLastCalledWith({ from: '2026-12-21T00:00:00.000Z', to: '2026-12-22T12:00:00.000Z', timezone: 'UTC' });
    fireEvent.click(screen.getByRole('button', { name: '1 day' }));
    // Presets resolve a new UTC calendar interval.
    expect(apply).toHaveBeenLastCalledWith({ from: '2026-12-22T00:00:00.000Z', to: '2026-12-22T12:00:00.000Z', timezone: 'UTC' });
    rerender(view(true));
    // Disabled controls cannot change the selection.
    expect(screen.getByRole('button', { name: '1 day' })).toBeDisabled();
  });
});

it('marks the applied preset, formats UTC bounds and restores custom fields', () => {
  const wrap = (from: string, to: string) => <NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}>
    <PerformancePeriod period={{ from, to, timezone: 'UTC' }} onApply={vi.fn()} />
  </NextIntlClientProvider>;
  const { rerender } = render(wrap('2026-11-24T00:00:00.000Z', '2026-12-23T00:12:34.567Z'));
  // Visible dates omit seconds while semantic dates retain full precision.
  expect(screen.getByText(/Nov 24, 2026 00:00/)).toHaveAttribute('datetime', '2026-11-24T00:00:00.000Z');
  expect(screen.getByTitle('2026-12-23T00:12:34.567Z')).toHaveTextContent('Dec 23, 2026 00:12');
  expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  rerender(wrap('2026-12-01T00:00:00.000Z', '2026-12-12T00:00:00.000Z'));
  // An unmatched interval is explicitly custom and its end field is inclusive.
  expect(screen.getByRole('button', { name: 'Custom dates' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(screen.getByRole('button', { name: 'Custom dates' }));
  expect(screen.getByLabelText('Start date (UTC)')).toHaveValue('2026-12-01');
  expect(screen.getByLabelText('End date (UTC)')).toHaveValue('2026-12-11');
});
