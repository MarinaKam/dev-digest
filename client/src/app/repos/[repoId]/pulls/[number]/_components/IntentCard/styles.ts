import type { CSSProperties } from "react";

export const s = {
  quote: {
    margin: "0 0 16px",
    fontSize: 14,
    lineHeight: 1.5,
    fontStyle: "italic",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  grid: {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: 18,
  } satisfies CSSProperties,
  colHead: {
    display: "flex",
    alignItems: "center",
    gap: 6,
    marginBottom: 8,
    fontSize: 11,
    fontWeight: 700,
    letterSpacing: "0.04em",
    textTransform: "uppercase",
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  list: {
    listStyle: "none",
    margin: 0,
    padding: 0,
    display: "flex",
    flexDirection: "column",
    gap: 6,
  } satisfies CSSProperties,
  item: {
    display: "flex",
    gap: 8,
    fontSize: 12.5,
    lineHeight: 1.45,
  } satisfies CSSProperties,
  sources: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: 8,
    marginTop: 16,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  sourceUsed: {
    fontFamily: "var(--font-mono, monospace)",
    color: "var(--text-secondary)",
  } satisfies CSSProperties,
  sourceUnavailable: {
    fontFamily: "var(--font-mono, monospace)",
    color: "var(--text-muted)",
    textDecoration: "line-through",
  } satisfies CSSProperties,
  right: {
    display: "flex",
    alignItems: "center",
    gap: 10,
  } satisfies CSSProperties,
  skeleton: {
    display: "flex",
    flexDirection: "column",
    gap: 10,
  } satisfies CSSProperties,
} as const;
