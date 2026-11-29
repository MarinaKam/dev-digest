import type { CSSProperties } from "react";

/* Design: `ScreenConventions` in screen_conv_conf.jsx. */
export const s = {
  toolbar: { display: "flex", alignItems: "center", gap: 10, marginBottom: 16 } satisfies CSSProperties,
  count: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  toolbarEnd: { marginLeft: "auto" } satisfies CSSProperties,
} as const;
