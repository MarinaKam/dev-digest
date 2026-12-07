import type { CSSProperties } from "react";

export const s = {
  stack: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  wrap: {
    padding: 18,
    borderRadius: 10,
    border: "1px solid var(--border)",
    background: "var(--bg-elevated)",
  } satisfies CSSProperties,
  titleRow: { display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" } satisfies CSSProperties,
  label: { fontSize: 15, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  summary: {
    fontSize: 14,
    lineHeight: 1.55,
    color: "var(--text-secondary)",
    marginTop: 8,
  } satisfies CSSProperties,
  costLine: {
    marginTop: 10,
    paddingTop: 8,
    borderTop: "1px solid var(--border)",
  } satisfies CSSProperties,
  actions: { display: "inline-flex", alignItems: "center", gap: 10, flexWrap: "wrap" } satisfies CSSProperties,
  stale: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
  error: {
    padding: "10px 14px",
    borderRadius: 8,
    border: "1px solid var(--crit)",
    background: "var(--crit-bg)",
    color: "var(--text-primary)",
    fontSize: 13,
  } satisfies CSSProperties,
  note: { display: "block", marginTop: 4, color: "var(--text-muted)", fontSize: 12 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 8, marginTop: 10 } satisfies CSSProperties,
} as const;
