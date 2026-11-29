import type { CSSProperties } from "react";

export const s = {
  row: { display: "inline-flex", alignItems: "center", gap: 12 } satisfies CSSProperties,
  item: (color: string): CSSProperties => ({
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    paddingBottom: 2,
    borderBottomWidth: 1,
    borderBottomStyle: "dotted",
    borderBottomColor: color,
    color,
    fontSize: 12,
    fontWeight: 600,
  }),
} as const;
