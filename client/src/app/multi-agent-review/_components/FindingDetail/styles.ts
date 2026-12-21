import type { CSSProperties } from "react";

export const card = (color: string, muted: boolean): CSSProperties => ({
  borderStyle: "solid", borderWidth: "1px 1px 1px 3px", borderTopColor: "var(--border)", borderRightColor: "var(--border)", borderBottomColor: "var(--border)", borderLeftColor: color,
  borderRadius: 8, background: "var(--bg-elevated)", overflow: "hidden", overflowWrap: "anywhere", opacity: muted ? 0.7 : 1,
});
export const title = (dismissed: boolean): CSSProperties => ({
  fontSize: 14, fontWeight: 600, lineHeight: 1.5, margin: 0, color: "var(--text-primary)",
  textDecoration: dismissed ? "line-through" : "none",
});
export const s = {
  header: { display: "grid", gap: 10, padding: "14px 16px" },
  meta: { display: "flex", alignItems: "baseline", flexWrap: "wrap", gap: "6px 12px" },
  confidence: { color: "var(--text-muted)", fontFamily: "var(--font-mono)", fontSize: 11.5, whiteSpace: "nowrap" },
  body: { padding: "14px 16px 16px", borderTop: "1px solid var(--border)", display: "grid", gap: 14 },
  prose: { fontSize: 13.5, lineHeight: 1.6, color: "var(--text-secondary)" },
  suggestion: { border: "1px solid var(--border)", borderRadius: 6, background: "var(--bg-surface)" },
  suggestionLabel: { cursor: "pointer", padding: "10px 12px", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)" },
  fix: { padding: "0 12px 12px", fontSize: 13, lineHeight: 1.6, color: "var(--text-secondary)" },
  actions: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 },
} satisfies Record<string, CSSProperties>;
