"use client";

import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { AgentPerf, AgentStats, PerformancePeriod, PerformanceRuns } from '@devdigest/shared';
import { api } from '@/lib/api';
import { useQueryParams } from '@/lib/query-params';
import { performanceSearch, presetPeriod, urlPeriod } from '@/lib/agent-performance-period';

export const performanceKeys = {
  dashboard: (period: PerformancePeriod | null) => ['agent-performance', period?.from, period?.to] as const,
  stats: (id: string, period: PerformancePeriod | null) => ['agent-stats', id, period?.from, period?.to] as const,
  history: (id: string, period: PerformancePeriod | null, page: number) => ['agent-performance-runs', id, period?.from, period?.to, page] as const,
};
const options = { retry: false, refetchOnWindowFocus: false, refetchOnReconnect: false } as const;

export function useAgentPerformance(period: PerformancePeriod | null) {
  return useQuery({ ...options, queryKey: performanceKeys.dashboard(period), enabled: period !== null,
    queryFn: () => api.get<AgentPerf>(`/agents/performance?${performanceSearch(period as PerformancePeriod)}`) });
}
export function useAgentStats(id: string, period: PerformancePeriod | null) {
  return useQuery({ ...options, queryKey: performanceKeys.stats(id, period), enabled: !!id && period !== null,
    queryFn: () => api.get<AgentStats>(`/agents/${id}/stats?${performanceSearch(period as PerformancePeriod)}`) });
}
export function usePerformanceRuns(id: string, period: PerformancePeriod | null, page: number) {
  return useQuery({ ...options, queryKey: performanceKeys.history(id, period, page), enabled: !!id && period !== null,
    queryFn: () => api.get<PerformanceRuns>(`/agents/${id}/performance-runs?${performanceSearch(period as PerformancePeriod)}&page=${page}`) });
}

/** Persist resolved instants once. URL changes, including Back, are the source of truth. */
export function usePerformancePeriod() {
  const params = useQueryParams();
  const from = params.get('from');
  const to = params.get('to');
  const [now, setNow] = useState<Date | null>(null);
  useEffect(() => { setNow(new Date()); }, []);
  const missing = from === null && to === null;
  const period = now && !missing ? urlPeriod(from, to, new Date()) : null;
  const { setMany } = params;
  useEffect(() => {
    if (missing && now) {
      const initial = presetPeriod(30, now);
      setMany({ from: initial.from, to: initial.to });
    }
  }, [missing, now, setMany]);
  const apply = (next: PerformancePeriod) => setMany({ from: next.from, to: next.to, page: null, trace: null });
  return { period, apply, resolving: !now || missing };
}
