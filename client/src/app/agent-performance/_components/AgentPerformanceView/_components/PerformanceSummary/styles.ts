import type { CSSProperties } from 'react';
export const s = {
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(180px, 1fr))', gap: 14, overflowX: 'auto', paddingBottom: 4 },
  tile: { display: 'flex', flexDirection: 'column', background: 'var(--bg-elevated)', borderRadius: 9, border: '1px solid var(--border)', overflow: 'hidden' },
  note: { margin: 0, padding: '10px 18px 16px', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 },
  sample: { color: 'var(--warn)', fontSize: 11 },
  name: { fontSize: 17, overflowWrap: 'anywhere' },
} satisfies Record<string, CSSProperties>;
