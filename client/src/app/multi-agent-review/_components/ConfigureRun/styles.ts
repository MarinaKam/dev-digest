import type { CSSProperties } from "react";

export const s = {
  page: { width: "100%", maxWidth: 760, margin: "0 auto", padding: "24px 28px 44px", boxSizing: "border-box" },
  card: { marginTop: 24, overflow: "hidden" },
  section: { padding: 20, display: "grid", gap: 16 },
  pickers: { display: "flex", gap: 12, flexWrap: "wrap" },
  field: { flex: "1 1 240px", minWidth: 0, display: "grid", gap: 8, fontSize: 12.5, color: "var(--text-secondary)" },
  select: { width: "100%", minWidth: 0, padding: "10px 12px", borderRadius: 7, border: "1px solid var(--border-strong)", background: "var(--bg-elevated)", color: "var(--text-primary)", fontSize: 13.5 },
  agents: { border: 0, borderTop: "1px solid var(--border)", padding: 20, margin: 0, minWidth: 0, display: "grid", gap: 10 },
  legend: { padding: "0 8px", fontSize: 14, fontWeight: 700, color: "var(--text-primary)" },
  checkbox: { width: 16, height: 16, margin: "3px 0 0", accentColor: "var(--accent)", flexShrink: 0 },
  agentMain: { flex: "1 1 240px", minWidth: 0, display: "flex", flexWrap: "wrap", gap: "6px 16px", alignItems: "baseline" },
  name: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" },
  description: { display: "block", fontSize: 12.5, lineHeight: 1.5, color: "var(--text-secondary)", marginTop: 4 },
  copy: { flex: "1 1 220px", minWidth: 0 },
  estimate: { flex: "0 1 180px", marginLeft: "auto", textAlign: "right", fontSize: 11.5, fontFamily: "var(--font-mono)", lineHeight: 1.6, color: "var(--text-muted)" },
  footer: { borderTop: "1px solid var(--border)", background: "var(--bg-hover)", padding: 20, display: "grid", gap: 14 },
  summary: { fontSize: 13, color: "var(--text-primary)", fontVariantNumeric: "tabular-nums", margin: "0 0 4px" },
  actions: { display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12 },
} satisfies Record<string, CSSProperties>;

export const agentCard = (selected: boolean): CSSProperties => ({
  display: "flex", alignItems: "flex-start", gap: 12, padding: "12px 14px", borderRadius: 8,
  border: `1px solid ${selected ? "var(--accent)" : "var(--border)"}`,
  background: selected ? "var(--accent-bg)" : "var(--bg-elevated)", cursor: "pointer",
  transition: "border-color .12s, background .12s",
});
