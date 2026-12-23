import type { CSSProperties } from 'react';
export const COLORS = ['var(--accent)', 'var(--sugg)', 'var(--ok)', 'var(--warn)', 'var(--crit)'];
export const s = {
  title: { margin: '0 0 18px', color: 'var(--text-secondary)', fontSize: 14, fontWeight: 600 },
  muted: { fontSize: 13, color: 'var(--text-muted)' },
  legend: { listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 12 },
} satisfies Record<string, CSSProperties>;
