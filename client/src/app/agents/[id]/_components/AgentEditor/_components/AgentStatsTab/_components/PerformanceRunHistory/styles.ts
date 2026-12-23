import type { CSSProperties } from 'react';
export const s = {
  title: { fontSize: 15, fontWeight: 700, margin: '0 0 16px' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, marginBottom: 12 },
  controls: { display: 'flex', gap: 6 },
  card: { overflowX: 'auto', maxHeight: 480, overflowY: 'auto' },
  table: { width: '100%', borderCollapse: 'collapse', fontSize: 12 },
  th: { padding: '12px 14px', textAlign: 'left', color: 'var(--text-muted)', background: 'var(--bg-surface)', whiteSpace: 'nowrap' },
  cell: { padding: '12px 14px', borderTop: '1px solid var(--border)', whiteSpace: 'nowrap' },
  note: { color: 'var(--text-muted)', fontSize: 12 },
  link: { color: 'var(--accent)', textDecoration: 'none' },
} satisfies Record<string, CSSProperties>;
