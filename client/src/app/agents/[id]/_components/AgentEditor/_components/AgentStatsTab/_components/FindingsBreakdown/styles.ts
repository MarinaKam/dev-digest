import type { CSSProperties } from 'react';
export const s = {
  grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(320px, 100%), 1fr))', gap: 16 },
  title: { fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)', margin: '0 0 16px' },
  list: { listStyle: 'none', margin: 0, padding: 0 },
  note: { fontSize: 12, color: 'var(--text-muted)' },
} satisfies Record<string, CSSProperties>;
