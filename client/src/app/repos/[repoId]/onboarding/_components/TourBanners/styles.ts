import type { CSSProperties } from "react";

export const s = {
  stack: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
  notice: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    padding: "8px 12px",
    background: "var(--warn-bg)",
    border: "1px solid var(--border)",
    borderRadius: 8,
    color: "var(--fg-primary)",
    fontSize: 13,
  } satisfies CSSProperties,
  text: { minWidth: 0 } satisfies CSSProperties,
};
