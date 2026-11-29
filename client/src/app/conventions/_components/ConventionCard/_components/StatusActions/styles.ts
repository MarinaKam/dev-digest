import type { CSSProperties } from "react";

/* Design: `ConventionCard` in screen_conv_conf.jsx. */
export const s = {
  actions: { display: "flex", flexDirection: "column", gap: 7, flexShrink: 0, width: 150 } satisfies CSSProperties,
} as const;
