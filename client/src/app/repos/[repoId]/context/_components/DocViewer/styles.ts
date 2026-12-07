import type { CSSProperties } from "react";

export const s = {
  root: { padding: "20px 28px 32px", display: "flex", flexDirection: "column", gap: 16 } satisfies CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 14,
    flexWrap: "wrap",
    paddingBottom: 14,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  path: { fontSize: 14, fontWeight: 600, overflowWrap: "anywhere" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  toggle: {
    margin: 0,
    padding: 0,
    border: 0,
    minWidth: 0,
    display: "inline-flex",
    gap: 4,
  } satisfies CSSProperties,
  meta: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  saved: { fontSize: 12.5, color: "var(--ok)" } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 10, padding: 28 } satisfies CSSProperties,
} as const;
