import type { CSSProperties } from "react";

export const s = {
  toc: { position: "sticky", top: 16, alignSelf: "start" } satisfies CSSProperties,
  label: {
    margin: "0 0 8px",
    fontSize: 11,
    fontWeight: 600,
    letterSpacing: 0.4,
    textTransform: "uppercase",
    color: "var(--fg-muted)",
  } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  item: {
    width: "100%",
    padding: "6px 10px",
    background: "transparent",
    border: "none",
    borderRadius: 6,
    color: "var(--fg-secondary)",
    fontSize: 13,
    textAlign: "left",
    cursor: "pointer",
  } satisfies CSSProperties,
};
