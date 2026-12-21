import type { CSSProperties } from "react";

export const s = {
  results: { minWidth: 0, display: "grid", gap: 20 },
  header: { display: "flex", alignItems: "flex-start", justifyContent: "space-between", flexWrap: "wrap", gap: 16 },
  heading: { display: "grid", gap: 10, flex: "1 1 400px", minWidth: 0 },
  prLink: { color: "var(--text-primary)", textDecoration: "none" },
  columns: { display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(min(280px, 100%), 1fr)", gap: 14, overflowX: "auto", maxWidth: "100%", paddingBottom: 6 },
  tabs: { display: "flex", overflowX: "auto", gap: 2, borderBottom: "1px solid var(--border)" },
  details: { display: "flex", flexWrap: "wrap", alignItems: "flex-start", gap: 16 },
  findings: { flex: "1 1 240px", minWidth: 0, display: "grid", alignContent: "start", gap: 8 },
  detail: { flex: "2 1 300px", minWidth: 0 },
} satisfies Record<string, CSSProperties>;

export const agentTab = (active: boolean): CSSProperties => ({
  display: "inline-flex", alignItems: "center", gap: 8, padding: "12px 16px", whiteSpace: "nowrap",
  border: 0, borderBottom: `2px solid ${active ? "var(--accent)" : "transparent"}`,
  background: "transparent", color: active ? "var(--text-primary)" : "var(--text-muted)",
  fontSize: 13, fontWeight: active ? 600 : 500, cursor: "pointer",
});

export const findingButton = (active: boolean): CSSProperties => ({
  justifyContent: "flex-start", textAlign: "left", whiteSpace: "normal", lineHeight: 1.5, padding: "12px 14px",
  background: active ? "var(--accent-bg)" : "var(--bg-elevated)",
  borderColor: active ? "var(--accent)" : "var(--border)",
});
