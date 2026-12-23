import type { CSSProperties } from 'react';
export const s = {
  card: { overflowX: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 13 },
  th: { padding: '14px 16px', textAlign: 'left', color: 'var(--text-muted)', fontSize: 11, whiteSpace: 'nowrap', background: 'var(--bg-surface)', textTransform: 'uppercase', letterSpacing: '.04em' },
  sort: { background: 'transparent', border: 0, color: 'inherit', cursor: 'pointer', font: 'inherit', textTransform: 'inherit', padding: 0 },
  cell: { padding: '16px', textAlign: 'left', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap', fontWeight: 400 },
  link: { color: 'var(--accent)', fontWeight: 600, textDecoration: 'none' },
  sample: { color: 'var(--warn)', fontSize: 11 },
  expanded: { padding: '18px 24px', background: 'var(--bg-surface)', borderTop: '1px solid var(--border)' },
  note: { color: 'var(--text-muted)', fontSize: 12, lineHeight: 1.6, margin: '6px 0' },
  trend: { display: 'flex', gap: 20, alignItems: 'center', flexWrap: 'wrap', fontSize: 12 },
} satisfies Record<string, CSSProperties>;
