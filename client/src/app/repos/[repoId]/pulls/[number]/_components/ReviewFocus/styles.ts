import type { CSSProperties } from "react";

export const s = {
  section: {
    marginTop: 18,
    minWidth: 0,
    border: "1px solid var(--border)",
    borderRadius: 10,
    background: "var(--bg-elevated)",
    padding: 18,
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", gap: 10, marginBottom: 12 } satisfies CSSProperties,
  headerIcon: { color: "var(--text-muted)" } satisfies CSSProperties,
  title: {
    fontSize: 12,
    fontWeight: 700,
    letterSpacing: "0.07em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 6, margin: 0, paddingLeft: 18, listStyle: "disc" } satisfies CSSProperties,
  item: { fontSize: 13, lineHeight: 1.5, color: "var(--text-secondary)" } satisfies CSSProperties,
  where: {
    fontSize: 12,
    color: "var(--accent-text)",
    background: "transparent",
    border: "none",
    padding: 0,
    textAlign: "left",
    overflowWrap: "anywhere",
    cursor: "pointer",
  } satisfies CSSProperties,
  notInDiff: { fontSize: 12, color: "var(--text-muted)", marginTop: 4 } satisfies CSSProperties,
  empty: { fontSize: 13, color: "var(--text-muted)", margin: 0 } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
} as const;
