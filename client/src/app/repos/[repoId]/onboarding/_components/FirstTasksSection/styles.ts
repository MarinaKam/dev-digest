import type { CSSProperties } from "react";

export const s = {
  list: { listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  title: { fontSize: 14, fontWeight: 550, overflowWrap: "anywhere" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--fg-muted)", overflowWrap: "anywhere" } satisfies CSSProperties,
  muted: { color: "var(--fg-muted)", fontSize: 13, margin: 0 } satisfies CSSProperties,
};
