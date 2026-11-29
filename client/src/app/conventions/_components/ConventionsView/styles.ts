import type { CSSProperties } from "react";
import { PAGE_MAX_WIDTH } from "../../constants";

/* Design: `ScreenConventions` in screen_conv_conf.jsx. */
export const s = {
  page: { padding: "20px 28px 40px", maxWidth: PAGE_MAX_WIDTH, margin: "0 auto" } satisfies CSSProperties,
  loading: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
} as const;
