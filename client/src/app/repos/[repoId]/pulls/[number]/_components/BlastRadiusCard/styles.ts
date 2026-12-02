import type { CSSProperties } from "react";
import { scrollableCardStyle } from "../scrollableCard";

export const s = {
  card: { ...scrollableCardStyle, height: "100%" } satisfies CSSProperties,
  toolbar: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 } satisfies CSSProperties,
  right: { display: "flex", alignItems: "center", gap: 10, marginLeft: "auto" } satisfies CSSProperties,
  skeleton: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  body: { display: "flex", flexDirection: "column", gap: 14 } satisfies CSSProperties,
  empty: { margin: 0, fontSize: 13, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
