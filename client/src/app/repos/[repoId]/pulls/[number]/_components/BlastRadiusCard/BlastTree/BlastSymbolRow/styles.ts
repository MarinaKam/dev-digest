import type { CSSProperties } from "react";

const mono = "var(--font-mono, monospace)";

export const s = {
  head: (open: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    padding: "5px 6px",
    border: "none",
    borderRadius: 6,
    background: open ? "var(--bg-hover)" : "transparent",
    cursor: "pointer",
    textAlign: "left",
    color: "var(--text-primary)",
  }),
  codeIcon: { flexShrink: 0, color: "var(--accent)" } satisfies CSSProperties,
  chevron: (open: boolean): CSSProperties => ({
    flexShrink: 0,
    color: "var(--text-muted)",
    transform: open ? "rotate(90deg)" : "none",
    transition: "transform .12s",
  }),
  name: {
    fontFamily: mono,
    fontSize: 12.5,
    fontWeight: 600,
    overflow: "hidden",
    textOverflow: "ellipsis",
  } satisfies CSSProperties,
  count: {
    marginLeft: "auto",
    fontSize: 11,
    color: "var(--text-muted)",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  body: {
    display: "flex",
    flexDirection: "column",
    gap: 8,
    margin: "4px 0 8px 14px",
    padding: "2px 0 2px 14px",
    borderLeft: "1px solid var(--border-strong)",
  } satisfies CSSProperties,
  callers: {
    display: "flex",
    flexDirection: "column",
    gap: 4,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
  caller: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    fontSize: 12.5,
    position: "relative",
  } satisfies CSSProperties,
  arrow: { display: "inline-flex", color: "var(--text-muted)", flexShrink: 0 } satisfies CSSProperties,
  location: {
    fontFamily: mono,
    fontSize: 12,
    color: "var(--accent)",
    textDecoration: "none",
  } satisfies CSSProperties,
  locationPlain: {
    fontFamily: mono,
    fontSize: 12,
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  callerName: { marginLeft: "auto", fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  chips: {
    display: "flex",
    flexWrap: "wrap",
    gap: 6,
    margin: 0,
    padding: 0,
    listStyle: "none",
  } satisfies CSSProperties,
} as const;
