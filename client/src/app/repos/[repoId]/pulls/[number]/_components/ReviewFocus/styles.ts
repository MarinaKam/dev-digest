import type { CSSProperties } from "react";

export const s = {
  section: { marginTop: 18 } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 6, listStyle: "none", margin: 0, padding: 0 } satisfies CSSProperties,
  item: {
    width: "100%",
    textAlign: "left",
    fontSize: 13,
    color: "var(--text-secondary)",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "8px 12px",
  } satisfies CSSProperties,
  where: { color: "var(--accent-text)" } satisfies CSSProperties,
  notInDiff: { fontSize: 12, color: "var(--text-muted)", marginTop: 4 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
} as const;
