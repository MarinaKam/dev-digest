import type { CSSProperties } from "react";

/* Design: `ScreenConventions` in screen_conv_conf.jsx. */
export const s = {
  notice: (tone: "error" | "ok" | "info"): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "10px 13px",
    borderRadius: 8,
    marginBottom: 14,
    fontSize: 12.5,
    border: `1px solid ${tone === "error" ? "var(--crit)" : tone === "ok" ? "var(--ok)" : "var(--border)"}`,
    background: tone === "error" ? "var(--crit-bg)" : tone === "ok" ? "var(--ok-bg)" : "var(--bg-elevated)",
    color: "var(--text-primary)",
  }),
  /* `ddspin` is defined in src/vendor/ui/styles.css. */
  spin: { animation: "ddspin 1s linear infinite", flexShrink: 0 } satisfies CSSProperties,
  noticeLink: { marginLeft: "auto", color: "var(--accent-text)", fontSize: 12.5 } satisfies CSSProperties,
} as const;
