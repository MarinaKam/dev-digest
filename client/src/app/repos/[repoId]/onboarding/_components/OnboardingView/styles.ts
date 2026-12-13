import type { CSSProperties } from "react";

export const s = {
  skeleton: { display: "flex", flexDirection: "column", gap: 12, padding: 28 } satisfies CSSProperties,
  page: { height: "100%", overflow: "auto" } satisfies CSSProperties,
  alert: { margin: 0, padding: "12px 28px 0", fontSize: 13, color: "var(--crit)" } satisfies CSSProperties,
  ready: {
    display: "grid",
    gridTemplateColumns: "200px minmax(0, 1fr)",
    gap: 28,
    padding: 28,
    maxWidth: 1100,
  } satisfies CSSProperties,
  main: { display: "flex", flexDirection: "column", gap: 16, minWidth: 0 } satisfies CSSProperties,
};
