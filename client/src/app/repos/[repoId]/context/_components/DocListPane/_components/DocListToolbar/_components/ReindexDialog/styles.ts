import type { CSSProperties } from "react";

export const s = {
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
  body: { padding: 24 } satisfies CSSProperties,
  text: { margin: 0, fontSize: 13.5, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
