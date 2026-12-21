import type { CSSProperties } from "react";

export const s = {
  card: { padding: 14, border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)", display: "grid", gap: 12, overflowWrap: "anywhere" },
  heading: { display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: 8 },
  metrics: { display: "flex", alignItems: "flex-start", gap: 24, flexWrap: "wrap", margin: 0 },
  metric: { display: "grid", gap: 5 },
  value: { margin: 0, fontSize: 13, minHeight: 30, display: "flex", alignItems: "center", color: "var(--text-secondary)", fontVariantNumeric: "tabular-nums" },
} satisfies Record<string, CSSProperties>;
