import type { CSSProperties } from "react";

export const s = {
  skeleton: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  meta: {
    display: "flex",
    alignItems: "center",
    gap: 12,
    flexWrap: "wrap",
    paddingBottom: 14,
    marginBottom: 14,
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  metaText: { fontSize: 12.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
