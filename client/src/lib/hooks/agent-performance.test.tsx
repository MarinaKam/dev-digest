import { useState, type ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makePerformance, PERFORMANCE_PERIOD } from '@/test/fixtures/agent-performance';
import { performanceSearch } from '@/lib/agent-performance-period';
import { useAgentPerformance, useAgentStats, usePerformancePeriod, usePerformanceRuns } from './agent-performance';

const nav = vi.hoisted(() => ({ search: '', replace: vi.fn() }));
vi.mock('next/navigation', () => ({ usePathname: () => '/agent-performance',
  useRouter: () => ({ replace: nav.replace }), useSearchParams: () => new URLSearchParams(nav.search) }));
const clients: QueryClient[] = [];
function Wrapper({ children }: { children: ReactNode }) {
  const [client] = useState(() => {
    const value = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    clients.push(value); return value;
  });
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T12:00:00Z'));
  nav.search = ''; nav.replace.mockReset();
});
afterEach(() => { cleanup(); clients.splice(0).forEach((c) => { c.clear(); }); vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('performance hooks', () => {
  it('AC-9 AC-10 AC-12 isolates late responses and reports failed refetch, with GET only', async () => {
    const pending = new Map<string, (response: Response) => void>();
    const requests: (RequestInit | undefined)[] = [];
    let fail = false;
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      requests.push(init);
      if (fail) return Promise.resolve(new Response('{}', { status: 500 }));
      return new Promise<Response>((resolve) => pending.set(url, resolve));
    });
    const next = { ...PERFORMANCE_PERIOD, from: '2026-01-10T00:00:00.000Z' };
    const { result, rerender } = renderHook(({ period }) => {
      const query = useAgentPerformance(period);
      return { data: query.data, isError: query.isError, refetch: query.refetch };
    }, { initialProps: { period: PERFORMANCE_PERIOD }, wrapper: Wrapper });
    rerender({ period: next });
    const urls = [...pending.keys()];
    const first = urls[0]; const second = urls[1];
    if (!first || !second) throw new Error("Expected two independent requests");
    act(() => pending.get(second)?.(Response.json(makePerformance({ period: next, agents: [] }))));
    await waitFor(() => {
      // The visible data belongs to the newly selected range.
      expect(result.current.data?.period).toEqual(next);
    });
    act(() => pending.get(first)?.(Response.json(makePerformance())));
    // A late old response cannot replace the current selection.
    expect(result.current.data?.agents).toEqual([]);
    fail = true;
    await act(async () => { await result.current.refetch(); });
    // Failed refetch is explicit even though the cache retains its old successful value.
    await waitFor(() => {
      // Query observers report the refetch failure after batched notification.
      expect(result.current.isError).toBe(true);
    });
    // Network requests remain reads throughout the interaction.
    expect(requests.every((request) => !request?.method || request.method === 'GET')).toBe(true);
  });
  it('AC-2 AC-12 persists defaults, reloads exact bounds and follows URL Back changes', () => {
    const { result, rerender } = renderHook(() => usePerformancePeriod());
    // The default is resolved into the URL exactly once per uninitialized route.
    expect(nav.replace).toHaveBeenCalledWith(expect.stringContaining('from=2026-11-23'));
    nav.search = performanceSearch(PERFORMANCE_PERIOD); rerender();
    // Existing URL bounds override the captured default.
    expect(result.current.period).toEqual(PERFORMANCE_PERIOD);
    act(() => result.current.apply({ ...PERFORMANCE_PERIOD, from: '2026-01-02T00:00:00.000Z' }));
    // Applying clears only dependent page/trace state and retains resolved instants.
    expect(nav.replace).toHaveBeenLastCalledWith(expect.stringContaining('from=2026-01-02'));
    nav.search = 'from=invalid&to=invalid'; rerender();
    // Invalid URL bounds disable statistics rather than inventing a default.
    expect(result.current.period).toBeNull();
    nav.search = performanceSearch(PERFORMANCE_PERIOD); rerender();
    // Back navigation restores its previous range.
    expect(result.current.period).toEqual(PERFORMANCE_PERIOD);
  });
  it('AC-2 AC-10 invalid periods issue no dashboard, detail or history requests', () => {
    const fetch = vi.fn(); vi.stubGlobal('fetch', fetch);
    renderHook(() => { useAgentPerformance(null); useAgentStats('agent', null); usePerformanceRuns('agent', null, 1); }, { wrapper: Wrapper });
    // All data entry points are disabled on invalid bounds.
    expect(fetch).not.toHaveBeenCalled();
  });
});
