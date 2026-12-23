import type { CSSProperties } from 'react';
export const s = {
  root: { display: 'grid', gap: 10 },
  controls: { display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap' },
  label: { fontSize: 12, color: 'var(--text-muted)', overflowWrap: 'anywhere' },
  editor: { display: 'flex', gap: 12, alignItems: 'end', flexWrap: 'wrap', border: '1px solid var(--border)', borderRadius: 8, padding: 14 },
  field: { display: 'grid', gap: 6, fontSize: 12, color: 'var(--text-secondary)' },
  input: { color: 'var(--text-primary)', background: 'var(--bg-elevated)', border: '1px solid var(--border)', padding: 8, borderRadius: 6, font: 'inherit' },
} satisfies Record<string, CSSProperties>;
