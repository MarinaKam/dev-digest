import { renderToString } from 'react-dom/server';
import { hydrateRoot } from 'react-dom/client';
import { useSyncExternalStore } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { NextIntlClientProvider } from 'next-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePerformance, makePerformanceRow, PERFORMANCE_PERIOD } from '@/test/fixtures/agent-performance';
import { RepoProvider } from '@/lib/repo-context';
import { makeRepo, REPO_ID } from '@/test/fixtures/repos';
import { performanceSearch } from '@/lib/agent-performance-period';
import messages from '../../../../../messages/en/agentPerformance.json';
import shell from '../../../../../messages/en/shell.json';
import { AgentPerformanceView } from './AgentPerformanceView';
import { sortRows } from './helpers';

const nav = vi.hoisted(() => ({ search: '', listeners: new Set<() => void>() }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/agent-performance',
  useRouter: () => ({ push: vi.fn(), replace: (url: string) => {
    nav.search = url.split('?')[1] ?? ''; nav.listeners.forEach((fn) => { fn(); });
  } }),
  useSearchParams: () => new URLSearchParams(useSyncExternalStore((fn) => {
    nav.listeners.add(fn); return () => { nav.listeners.delete(fn); };
  }, () => nav.search, () => nav.search)),
}));
let client: QueryClient;
const requests: { path: string; method: string }[] = [];
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  nav.search = performanceSearch(PERFORMANCE_PERIOD); requests.length = 0;
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});
afterEach(() => { cleanup(); client.clear(); vi.unstubAllGlobals(); vi.useRealTimers(); });
function view() {
  return (<QueryClientProvider client={client}><NextIntlClientProvider locale="en" messages={{ agentPerformance: messages, shell }}>
    <RepoProvider><AgentPerformanceView /></RepoProvider>
  </NextIntlClientProvider></QueryClientProvider>);
}
function mount() { return render(view()); }
function respond(value: ReturnType<typeof makePerformance>) {
  vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    requests.push({ path, method: init?.method ?? 'GET' });
    if (path === '/repos') return Promise.resolve(Response.json([makeRepo()]));
    if (path === `/repos/${REPO_ID}/pulls`) return Promise.resolve(Response.json([]));
    if (!url.includes('/agents/performance')) throw new Error(`Unexpected request ${url}`);
    return Promise.resolve(Response.json(value));
  });
}
describe('AgentPerformanceView', () => {
  it('AC-1 AC-3 AC-4 AC-6 AC-10 renders the styled dashboard, sorts, expands and links without writes', async () => {
    respond(makePerformance({ agents: [makePerformanceRow(), makePerformanceRow({ agent_id: null, agent_name: 'Deleted', runs: 0, avg_cost_usd: null })] }));
    mount();
    // Initial loading must never be represented as metric zeros.
    expect(screen.getByRole('status', { name: 'Loading performance…' })).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Agent Performance' });
    // Table dates are minute precision with the original ISO timestamp available.
    expect(within(table).getAllByText('Jan 20, 00:00')[0]).toHaveAttribute('title', '2026-01-20T00:00:00.000Z');
    // Navigation is global and independent of a selected repository.
    expect(screen.getByRole('link', { name: 'Agent Performance' })).toHaveAttribute('href', '/agent-performance');
    expect(screen.getByText('GLOBAL')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'By agent' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'By model' })).toBeInTheDocument();
    expect(within(table).getByText('$0.00005')).toBeInTheDocument();
    expect(within(table).getByRole('link', { name: 'View' })).toHaveAttribute('href', expect.stringContaining(performanceSearch(PERFORMANCE_PERIOD)));
    expect(within(table).getByRole('button', { name: /no longer exists/ })).toBeDisabled();
    fireEvent.click(within(table).getByRole('button', { name: 'Expand Security' }));
    // Expansion discloses the bounded trend and its denominators.
    expect(within(table).getByRole('button', { name: 'Collapse Security' })).toHaveAttribute('aria-expanded', 'true');
    expect(within(table).getByText(/Latest 2 completed runs/)).toBeInTheDocument();
    expect(within(table).getByText(/2 cost samples/)).toBeInTheDocument();
    fireEvent.click(within(table).getByRole('button', { name: /Avg cost/ }));
    // Sorting is accessible, linkable, and keeps the selected bounds.
    expect(within(table).getByRole('columnheader', { name: /Avg cost/ })).toHaveAttribute('aria-sort', 'descending');
    expect(nav.search).toContain('from=2026-01-01');
    // A cold PR cache exercises the inherited shell badge with an active repository.
    await waitFor(() => expect(requests).toContainEqual({ path: `/repos/${REPO_ID}/pulls`, method: 'GET' }));
    const featureRequests = requests.filter(({ path }) => path === '/agents/performance');
    // The feature reads metrics, and never starts a review, run, sync or billing request.
    expect(featureRequests.length).toBeGreaterThan(0);
    expect(featureRequests.every(({ method }) => method === 'GET')).toBe(true);
    expect(requests.filter(({ path }) => !['/agents/performance', '/repos', `/repos/${REPO_ID}/pulls`].includes(path))).toEqual([]);
    expect(requests.some(({ path }) => /\/(reviews?|runs?)(\/|$)/.test(path))).toBe(false);
  });
  it('AC-9 shows error/retry and workspace/period emptiness without stale metrics', async () => {
    respond(makePerformance()); mount();
    await screen.findByRole('table');
    vi.stubGlobal('fetch', () => Promise.resolve(new Response('{}', { status: 500 })));
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByRole('alert');
    // A failed refetch must not leave fresh-looking metric data.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    const empty = makePerformance();
    empty.agents = []; empty.summary.runs = 0; empty.summary.total_cost_usd = null;
    empty.cost_by_agent = []; empty.cost_by_model = [];
    respond(empty);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await screen.findByText('No agents or runs in this workspace.');
    // Unknown cost is explicitly absent, rather than a zero-cost chart.
    expect(screen.getAllByText('No counted cost in this period.')).toHaveLength(2);
    respond({ ...empty, agents: [makePerformanceRow({ runs: 0 })] });
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await screen.findByText('No runs in this period.');
    // Period emptiness includes actionable guidance before the retained table.
    const hint = screen.getByText('Choose a wider period or different dates to see stored runs.');
    expect(hint.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
  it('AC-5 distinguishes 0, 1, 19 and 20 decision samples', async () => {
    respond(makePerformance({ agents: [0, 1, 19, 20].map((count) => makePerformanceRow({
      agent_id: `00000000-0000-4000-8000-${String(count).padStart(12, '0')}`, agent_name: `Sample ${count}`,
      accepted: count, dismissed: 0, decisions: count, accept_rate: count ? 1 : null,
    })) }));
    mount(); const table = await screen.findByRole('table');
    // Zero has no decision rate, 1–19 is small, and 20 is no longer flagged.
    expect(within(table).getAllByText('Small sample')).toHaveLength(2);
    expect(within(table).getAllByText('No decisions')).toHaveLength(1);
    expect(within(table).getByText('100% · 20 / 20 decisions')).toBeInTheDocument();
  });
  it('AC-6 sorts nulls last in both directions and breaks ties by identity', () => {
    const a = makePerformanceRow({ agent_id: '00000000-0000-4000-8000-000000000001', avg_cost_usd: 0 });
    const b = makePerformanceRow({ agent_id: '00000000-0000-4000-8000-000000000002', avg_cost_usd: 0 });
    const unknown = makePerformanceRow({ agent_id: null, avg_cost_usd: null });
    for (const ascending of [false, true]) {
      // Null order and tie-break do not reverse with the primary column.
      expect(sortRows([unknown, b, a], 'avg_cost_usd', ascending).map((row) => row.agent_id)).toEqual([a.agent_id, b.agent_id, null]);
    }
  });
  it('AC-12 changing period hides old metrics until the matching request completes', async () => {
    respond(makePerformance()); mount(); await screen.findByRole('table');
    let resolve: ((value: Response) => void) | undefined;
    vi.stubGlobal('fetch', () => new Promise<Response>((done) => { resolve = done; }));
    fireEvent.click(screen.getByRole('button', { name: '1 day' }));
    // Previous-period rows cannot flash under the new range label.
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    act(() => resolve?.(Response.json(makePerformance({ agents: [] }))));
    await waitFor(() => {
      // Only the new response is shown after the range transition.
      expect(screen.getByText('No agents or runs in this workspace.')).toBeInTheDocument();
    });
  });
});

it('hydrates missing bounds without mismatch when the browser clock differs', async () => {
  nav.search = '';
  respond(makePerformance());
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
