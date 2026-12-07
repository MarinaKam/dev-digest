import type { CSSProperties } from "react";

export const s = {
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 16,
    flexWrap: "wrap",
  } satisfies CSSProperties,
  text: { minWidth: 0 } satisfies CSSProperties,
  title: { margin: 0, fontSize: 22, fontWeight: 600, color: "var(--fg-primary)" } satisfies CSSProperties,
  name: { fontFamily: "var(--font-mono, monospace)", color: "var(--accent)" } satisfies CSSProperties,
  subline: { margin: "4px 0 0", fontSize: 13, color: "var(--fg-muted)" } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  feedback: { fontSize: 12, color: "var(--fg-muted)", minWidth: 70 } satisfies CSSProperties,
};
