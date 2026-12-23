import type { CSSProperties } from 'react';
export const s = {
  root: { minWidth: 0, padding: '6px 0' },
  heading: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 12, fontSize: 13, marginBottom: 6 },
  label: { minWidth: 0, overflowWrap: 'anywhere', color: 'var(--text-secondary)' },
  track: { height: 8, background: 'var(--bg-hover)', borderRadius: 3, overflow: 'hidden' },
  bar: { height: '100%', background: 'var(--accent)', borderRadius: 3 },
} satisfies Record<string, CSSProperties>;
