import type { CSSProperties } from "react";

export const s = {
  wrap: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 10,
  } satisfies CSSProperties,
  reason: {
    flex: 1,
    minWidth: 0,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  hint: {
    margin: 0,
    fontSize: 11.5,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
} as const;
