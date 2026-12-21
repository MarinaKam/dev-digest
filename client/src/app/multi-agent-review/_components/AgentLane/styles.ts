import type { CSSProperties } from "react";

export const s = {
  lane: { display: "grid", alignContent: "start", gap: 10, minWidth: 0 },
  log: { border: "1px solid var(--border)", borderRadius: 8, background: "var(--bg-surface)", overflow: "hidden", padding: 10, fontSize: 12, color: "var(--text-muted)" },
  empty: { padding: "20px 8px", textAlign: "center", color: "var(--text-muted)", fontSize: 13 },
} satisfies Record<string, CSSProperties>;
