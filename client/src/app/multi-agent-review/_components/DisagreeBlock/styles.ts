import type { CSSProperties } from "react";

export const s = {
  card: { padding: 16, border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-elevated)", display: "grid", gap: 14, minWidth: 0 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" },
  toggle: { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "var(--text-secondary)", marginLeft: "auto" },
  group: { border: "1px solid var(--border)", borderRadius: 7, overflow: "hidden", overflowWrap: "anywhere" },
  groupHeader: { padding: "10px 12px", background: "var(--bg-hover)", display: "flex", alignItems: "baseline", gap: "6px 16px", flexWrap: "wrap" },
  groupTitle: { fontSize: 13, fontWeight: 600, margin: 0, flex: "1 1 220px", color: "var(--text-primary)" },
  take: { display: "flex", alignItems: "center", gap: 10, padding: "10px 12px", flexWrap: "wrap", borderTop: "1px solid var(--border)" },
  agent: { flex: "1 1 180px", fontSize: 13, fontWeight: 500, color: "var(--text-secondary)" },
  actions: { display: "flex", gap: 6, flexWrap: "wrap" },
} satisfies Record<string, CSSProperties>;
