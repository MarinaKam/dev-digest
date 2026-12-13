import type { CSSProperties } from "react";

export const s = {
  chips: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 16,
  } satisfies CSSProperties,
  chip: {
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    fontSize: 12.5,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  icon: { color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  count: {
    fontWeight: 650,
    color: "var(--text-primary)",
    fontVariantNumeric: "tabular-nums",
  } satisfies CSSProperties,
} as const;
