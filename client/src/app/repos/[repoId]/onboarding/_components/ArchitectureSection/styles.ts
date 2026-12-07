import type { CSSProperties } from "react";

export const s = {
  stack: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  facts: {
    display: "grid",
    gridTemplateColumns: "max-content 1fr",
    gap: "6px 16px",
    margin: 0,
    fontSize: 13,
  } satisfies CSSProperties,
  factRow: { display: "contents" } satisfies CSSProperties,
  label: { color: "var(--fg-muted)", margin: 0 } satisfies CSSProperties,
  value: { margin: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  missing: { color: "var(--fg-muted)", fontSize: 13, margin: 0 } satisfies CSSProperties,
};
