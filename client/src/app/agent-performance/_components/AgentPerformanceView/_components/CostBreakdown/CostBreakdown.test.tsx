import { cleanup, render, screen } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, expect, it } from 'vitest';
import messages from '../../../../../../../messages/en/agentPerformance.json';
import { CostBreakdown } from './CostBreakdown';

afterEach(cleanup);
it('orders costs descending and exposes full names without mutating the response', () => {
  const segments = [{ key: 'a', label: 'A very long provider / model name', value: 1 }, { key: 'b', label: 'Largest', value: 9 }, { key: 'c', label: 'Middle', value: 3 }];
  render(<NextIntlClientProvider locale="en" messages={{ agentPerformance: messages }}><CostBreakdown title="By model" segments={segments} /></NextIntlClientProvider>);
  // Users see the largest contributor first, with untruncated accessible names.
  expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual(['Largest$9.00', 'Middle$3.00', 'A very long provider / model name$1.00']);
  expect(screen.getByText('A very long provider / model name')).toHaveAttribute('title', 'A very long provider / model name');
  // Sorting a view must not reorder shared cached data.
  expect(segments.map((segment) => segment.key)).toEqual(['a', 'b', 'c']);
});
