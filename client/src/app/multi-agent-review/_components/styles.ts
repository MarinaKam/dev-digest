import type { CSSProperties } from "react";

export const s = {
  page: { width: "100%", maxWidth: 1200, margin: "0 auto", padding: "24px 28px 44px", minWidth: 0, boxSizing: "border-box" },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center", gap: 16, flexWrap: "wrap", marginBottom: 20 },
  title: { fontSize: 20, fontWeight: 700, lineHeight: 1.35, color: "var(--text-primary)", margin: 0 },
  subtitle: { fontSize: 13.5, lineHeight: 1.6, color: "var(--text-secondary)", margin: "8px 0 0" },
  sectionTitle: { fontSize: 14, fontWeight: 700, color: "var(--text-primary)", margin: 0 },
  row: { display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" },
  muted: { fontSize: 12, color: "var(--text-muted)", lineHeight: 1.5, margin: 0 },
  link: { color: "var(--accent-text)", fontSize: 12.5, textDecoration: "none" },
  mono: { fontFamily: "var(--font-mono)", fontSize: 12, color: "var(--text-muted)", overflowWrap: "anywhere" },
  label: { fontSize: 10.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.05em", color: "var(--text-muted)" },
  error: { padding: "10px 12px", borderRadius: 6, background: "var(--crit-bg)", color: "var(--crit)", fontSize: 13, lineHeight: 1.5 },
} satisfies Record<string, CSSProperties>;
