import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10, minWidth: 0 } satisfies CSSProperties,
  path: {
    flex: "0 1 auto",
    minWidth: 0,
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    fontSize: 13,
    color: "var(--accent)",
  } satisfies CSSProperties,
  percentile: { flexShrink: 0, fontSize: 12, color: "var(--fg-muted)" } satisfies CSSProperties,
  open: {
    flexShrink: 0,
    marginLeft: "auto",
    fontSize: 12,
    padding: "2px 10px",
    border: "1px solid var(--border)",
    borderRadius: 6,
    color: "var(--fg-primary)",
    textDecoration: "none",
  } satisfies CSSProperties,
  why: { margin: 0, fontSize: 13, color: "var(--fg-muted)" } satisfies CSSProperties,
  note: { margin: "0 0 10px", fontSize: 12, color: "var(--fg-muted)" } satisfies CSSProperties,
  missing: { color: "var(--fg-muted)", fontSize: 13, margin: 0 } satisfies CSSProperties,
};
