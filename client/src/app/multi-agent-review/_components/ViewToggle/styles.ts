import type { CSSProperties } from "react";

export const s = {
  group: { margin: 0, minWidth: 0, display: "inline-flex", padding: 3, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg-hover)", gap: 2 },
} satisfies Record<string, CSSProperties>;

export const segment = (active: boolean): CSSProperties => ({
  display: "inline-flex", alignItems: "center", gap: 6, padding: "6px 12px", borderRadius: 6,
  border: "none", fontSize: 13, fontWeight: 600, cursor: "pointer",
  background: active ? "var(--bg-elevated)" : "transparent",
  color: active ? "var(--text-primary)" : "var(--text-secondary)",
  boxShadow: active ? "0 1px 3px var(--border)" : "none",
});
