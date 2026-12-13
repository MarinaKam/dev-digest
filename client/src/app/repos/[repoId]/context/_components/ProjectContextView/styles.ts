import type { CSSProperties } from "react";

export const s = {
  layout: {
    display: "grid",
    gridTemplateColumns: "minmax(280px, 360px) minmax(0, 1fr)",
    height: "100%",
    minHeight: 0,
  } satisfies CSSProperties,
  main: { minHeight: 0, overflow: "auto" } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 12, padding: 28 } satisfies CSSProperties,
} as const;
