import type { CSSProperties } from "react";

export const s = {
  root: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  warning: {
    margin: 0,
    padding: "10px 12px",
    borderRadius: 7,
    fontSize: 13,
    lineHeight: 1.5,
    color: "var(--text-primary)",
    background: "var(--warn-bg)",
    border: "1px solid var(--warn)",
  } satisfies CSSProperties,
  textarea: {
    width: "100%",
    minHeight: 360,
    resize: "vertical",
    padding: "10px 12px",
    borderRadius: 7,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    color: "var(--text-primary)",
    fontSize: 13,
    lineHeight: 1.55,
  } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  error: { margin: 0, fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
} as const;
