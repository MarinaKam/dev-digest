import type { CSSProperties } from "react";

export const s = {
  bar: { display: "flex", alignItems: "center", gap: 4 } satisfies CSSProperties,
} as const;
