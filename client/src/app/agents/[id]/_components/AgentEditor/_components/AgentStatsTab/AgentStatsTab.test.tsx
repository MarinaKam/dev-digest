import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { useSyncExternalStore } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAgentStats, makePerformanceRun, makePerformanceRuns, PERFORMANCE_AGENT, PERFORMANCE_PERIOD } from '@/test/fixtures/agent-performance';
import { makeRunTrace } from '@/test/fixtures/runs';
import { performanceSearch } from '@/lib/agent-performance-period';
import messages from '../../../../../../../../messages/en/agentPerformance.json';
import runs from '../../../../../../../../messages/en/runs.json';
import { AgentStatsTab } from './AgentStatsTab';

const nav = vi.hoisted(() => ({ search: '', listeners: new Set<() => void>() }));
vi.mock('next/navigation', () => ({
  usePathname: () => `/agents/${PERFORMANCE_AGENT}`,
  useRouter: () => ({ replace: (url: string) => { nav.search = url.split('?')[1] ?? ''; nav.listeners.forEach((fn) => { fn(); }); } }),
  useSearchParams: () => new URLSearchParams(useSyncExternalStore((fn) => {
    nav.listeners.add(fn); return () => { nav.listeners.delete(fn); };
  }, () => nav.search, () => nav.search)),
}));
let client: QueryClient;
let historyError = false;
let traceMissing = false;
const requests: string[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  nav.search = `tab=stats&${performanceSearch(PERFORMANCE_PERIOD)}`;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  historyError = false; traceMissing = false; requests.length = 0;
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    requests.push(init?.method ?? 'GET');
    if (url.includes('/trace')) return Promise.resolve(traceMissing ? new Response('{}', { status: 404 }) : Response.json(makeRunTrace()));
    if (url.includes('/stats?')) return Promise.resolve(Response.json(makeAgentStats()));
    if (url.includes('/performance-runs?')) {
      if (historyError) return Promise.resolve(new Response('{}', { status: 500 }));
      return historyResponse(Number(new URL(url).searchParams.get('page')));
    }
    throw new Error(`Unexpected request ${url}`);
  });
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function view(id = PERFORMANCE_AGENT) {
  return <QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={{ agentPerformance: messages, runs }}>
    <AgentStatsTab agentId={id} />
  </NextIntlClientProvider></QueryClientProvider>;
}
describe('AgentStatsTab', () => {
  it('AC-4 AC-5 AC-7 AC-8 AC-10 renders matching metrics, paginates and opens/closes stored traces', async () => {
    render(view());
    await screen.findByText('Avg cost / run');
    const table = await screen.findByRole('table', { name: 'Run history' });
    // Table dates are minute precision with the original ISO timestamp available.
    expect(within(table).getAllByText('Jan 20, 00:00')[0]).toHaveAttribute('title', '2026-01-20T00:00:00.000Z');
    // Metrics keep cost precision, decision samples and all finding labels.
    expect(screen.getAllByText('$0.00005')).toHaveLength(2);
    expect(screen.getByText(/1 \/ 2 decisions/)).toBeInTheDocument();
    expect(screen.getByText(/Small sample/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Findings by severity' })).toBeInTheDocument();
    expect(screen.getAllByText('Other')).toHaveLength(2);
    expect(screen.getByRole('link', { name: 'Back to Agent Performance' })).toHaveAttribute('href', `/agent-performance?${performanceSearch(PERFORMANCE_PERIOD)}`);
    expect(within(table).getByText('Trace unavailable')).toBeInTheDocument();
    // Stored CI identity remains visible without inventing a local navigation target.
    expect(within(table).getByRole('cell', { name: '#42' })).toBeInTheDocument();
    expect(within(table).queryByRole('link', { name: '#42' })).not.toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: 'View trace' }));
    const drawer = await screen.findByRole('dialog');
    await within(drawer).findByText('Configuration');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    // Closing trace preserves period and metrics.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(nav.search).toContain(performanceSearch(PERFORMANCE_PERIOD));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByText('51 period runs · page 2');
    // Pagination counts the full period and exposes the final page separately.
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeEnabled();
    expect(requests.every((method) => method === 'GET')).toBe(true);
  });
  it('AC-8 AC-9 history and missing-trace failures preserve successful metrics', async () => {
    traceMissing = true; render(view());
    fireEvent.click(await screen.findByRole('button', { name: 'View trace' }));
    await screen.findByText(/No trace available/);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    historyError = true;
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('alert');
    // Failure of detail is independent of successful aggregate data.
    expect(screen.getByText('Avg cost / run')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    historyError = false;
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByRole('table');
  });
  it('AC-12 switching agents never renders the previous agent metrics while loading', async () => {
    const { rerender } = render(view()); await screen.findByText('Avg cost / run');
    vi.stubGlobal('fetch', () => new Promise<Response>(() => {}));
    rerender(view('00000000-0000-4000-8000-000000000099'));
    await waitFor(() => {
      // New query keys cannot reuse previous-agent values as placeholder data.
      expect(screen.queryByText('Avg cost / run')).not.toBeInTheDocument();
    });
    // Both independently loaded panels show loading for the new agent.
    expect(screen.getAllByRole('status', { name: 'Loading performance…' })).toHaveLength(2);
  });
});

function historyResponse(page: number) {

      return Promise.resolve(Response.json(makePerformanceRuns({ total: 51, page, items: page === 1 ? [makePerformanceRun(), makePerformanceRun({
        run_id: '00000000-0000-4000-8000-000000000101', source: 'ci', pr_number: 42, pr_id: null, repo_id: null, trace_available: false, cost_usd: null,
      })] : [makePerformanceRun({ run_id: '00000000-0000-4000-8000-000000000102', findings_count: 17, trace_available: false })] })));
}

it('hydrates missing bounds without mismatch when the browser clock differs', async () => {
  nav.search = '';

  const container = document.createElement('div');
  container.innerHTML = renderToString(view());
  document.body.append(container);
  vi.setSystemTime(new Date('2026-12-23T00:12:34.567Z'));
  const mismatch = vi.fn();
  const consoleError = vi.spyOn(console, 'error');
  let root: ReturnType<typeof hydrateRoot> | undefined;
  try {
    await act(async () => { root = hydrateRoot(container, view(), { onRecoverableError: mismatch }); });
    await waitFor(() => {
      // Default bounds are resolved by the mounted client, not server render time.
      expect(nav.search).toContain('to=2026-12-23T00%3A12%3A34.567Z');
    });
    // Hydration must neither recover from a mismatch nor warn about mismatched attributes.
    expect(mismatch).not.toHaveBeenCalled();
    expect(consoleError).not.toHaveBeenCalled();
  } finally {
    await act(async () => root?.unmount());
    container.remove();
    consoleError.mockRestore();
  }
});
