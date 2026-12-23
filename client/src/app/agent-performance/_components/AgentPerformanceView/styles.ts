import type { CSSProperties } from 'react';
export const s = {
  disclaimer: { margin: '18px 0 0', fontSize: 13, color: 'var(--text-muted)', lineHeight: 1.6 },
  page: { minWidth: 0, gridTemplateColumns: 'minmax(0, 1fr)', width: '100%', maxWidth: 1280, margin: '0 auto', padding: '28px 32px', display: 'grid', gap: 22, boxSizing: 'border-box' },
  header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 20, flexWrap: 'wrap' },
  title: { margin: '0 0 8px', fontSize: 24, fontWeight: 700, letterSpacing: '-0.02em' },
  muted: { fontSize: 13, color: 'var(--text-muted)', margin: 0, lineHeight: 1.6 },
  costs: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(360px, 100%), 1fr))', gap: 16 },
  sectionTitle: { fontSize: 12, textTransform: 'uppercase', letterSpacing: '.08em', color: 'var(--text-muted)', margin: '0 0 12px' },
} satisfies Record<string, CSSProperties>;
