import type { CSSProperties } from 'react';
export const s = {
  grid: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14, paddingBottom: 4 },
  label: { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', minHeight: 32 },
  value: { fontSize: 28, fontWeight: 700, minHeight: 40, display: 'flex', alignItems: 'baseline', overflowWrap: 'anywhere' },
  tile: { minWidth: 0, padding: 18, display: 'flex', flexDirection: 'column', background: 'var(--bg-elevated)', borderRadius: 9, border: '1px solid var(--border)', overflow: 'hidden' },
  note: { margin: 0, padding: '10px 0 0', fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.7 },
  sample: { color: 'var(--warn)', fontSize: 11 },
  name: { fontSize: 17, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
} satisfies Record<string, CSSProperties>;
