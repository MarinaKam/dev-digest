import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  row: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  command: {
    flex: 1,
    minWidth: 0,
    margin: 0,
    padding: "6px 10px",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 6,
    fontSize: 13,
    overflowX: "auto",
  } satisfies CSSProperties,
  copy: {
    flexShrink: 0,
    fontSize: 12,
    padding: "2px 10px",
    border: "1px solid var(--border)",
    borderRadius: 6,
    background: "transparent",
    color: "var(--fg-primary)",
    cursor: "pointer",
  } satisfies CSSProperties,
  status: { flexShrink: 0, minWidth: 70, fontSize: 12, color: "var(--fg-muted)" } satisfies CSSProperties,
  note: { margin: "2px 0 0", fontSize: 13, color: "var(--fg-muted)" } satisfies CSSProperties,
  missing: { color: "var(--fg-muted)", fontSize: 13, margin: 0 } satisfies CSSProperties,
};
