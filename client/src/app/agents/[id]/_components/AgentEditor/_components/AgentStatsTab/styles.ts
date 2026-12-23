import type { CSSProperties } from 'react';
export const s = {
  root: { width: '100%', boxSizing: 'border-box', gridTemplateColumns: 'minmax(0, 1fr)', display: 'grid', gap: 22, minWidth: 0, padding: 24 },
  header: { display: 'flex', justifyContent: 'space-between', gap: 14, alignItems: 'center' },
  link: { fontSize: 13, color: 'var(--accent)', textDecoration: 'none' },
  metrics: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(200px, 100%), 1fr))', gap: 12 },
  disclosures: { borderLeft: '2px solid var(--border)', paddingLeft: 14 },
  note: { margin: '4px 0', color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6 },
  sample: { color: 'var(--warn)' },
} satisfies Record<string, CSSProperties>;
