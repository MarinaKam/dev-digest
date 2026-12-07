import type { CSSProperties } from "react";

export const s = {
  card: {
    background: "var(--bg-surface)",
    border: "1px solid var(--border)",
    borderRadius: 10,
    scrollMarginTop: 16,
  } satisfies CSSProperties,
  heading: { margin: 0 } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    width: "100%",
    padding: "12px 16px",
    background: "transparent",
    border: "none",
    color: "var(--fg-primary)",
    fontSize: 15,
    fontWeight: 600,
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    color: "var(--fg-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .1s",
  }),
  body: { padding: "0 16px 16px" } satisfies CSSProperties,
};
