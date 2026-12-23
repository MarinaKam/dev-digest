import type { CSSProperties } from 'react';
export const s = {
  root: { display: 'grid', gap: 22, minWidth: 0, padding: 24 },
  header: { display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'center' },
  link: { fontSize: 13, color: 'var(--accent)', textDecoration: 'none' },
  metrics: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(165px, 1fr))', gap: 12, overflowX: 'auto' },
  disclosures: { borderLeft: '2px solid var(--border)', paddingLeft: 14 },
  note: { margin: '4px 0', color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 },
  sample: { color: 'var(--warn)' },
} satisfies Record<string, CSSProperties>;
