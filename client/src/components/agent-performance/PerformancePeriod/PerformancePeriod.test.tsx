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
    // An empty custom range cannot be submitted.
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Start date (UTC)'), { target: { value: '2026-12-21' } });
    fireEvent.change(screen.getByLabelText('End date (UTC)'), { target: { value: '2026-12-22' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    // Cancelling leaves the applied interval untouched.
    expect(apply).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Custom dates' }));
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
