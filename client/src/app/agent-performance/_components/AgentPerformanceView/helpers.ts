import type { AgentPerfRow } from '@devdigest/shared';
export const SORT_COLUMNS = ['agent_name', 'runs', 'avg_cost_usd', 'avg_latency_ms', 'accept_rate', 'last_run_at'] as const;
export type SortColumn = typeof SORT_COLUMNS[number];
export function sortColumn(value: string | null): SortColumn {
  return SORT_COLUMNS.find((column) => column === value) ?? 'runs';
}
function compareValue(left: string | number | null, right: string | number | null, ascending: boolean): number {
  if (left === null) return right === null ? 0 : 1;
  if (right === null) return -1;
  const comparison = typeof left === 'number' && typeof right === 'number' ? left - right : String(left).localeCompare(String(right));
  return comparison * (ascending ? 1 : -1);
}
export function sortRows(rows: AgentPerfRow[], column: SortColumn, ascending: boolean): AgentPerfRow[] {
  return [...rows].sort((a, b) => compareValue(a[column], b[column], ascending)
    || (a.agent_id ?? '~').localeCompare(b.agent_id ?? '~'));
}
