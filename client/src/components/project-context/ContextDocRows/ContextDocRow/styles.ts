import type { CSSProperties } from "react";

export const s = {
  row: (attached: boolean, dropTarget: boolean) =>
    ({
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "7px 10px",
      borderRadius: 8,
      border: `1px solid ${dropTarget ? "var(--accent)" : "var(--border)"}`,
      background: attached ? "var(--bg-hover)" : "transparent",
      listStyle: "none",
    }) satisfies CSSProperties,
  handle: (visible: boolean) =>
    ({
      display: "inline-grid",
      placeItems: "center",
      width: 14,
      color: "var(--text-muted)",
      cursor: visible ? "grab" : "default",
      visibility: visible ? "visible" : "hidden",
    }) satisfies CSSProperties,
  checkbox: { margin: 0, cursor: "pointer" } satisfies CSSProperties,
  text: { display: "flex", alignItems: "baseline", gap: 8, flex: 1, minWidth: 0 } satisfies CSSProperties,
  name: {
    fontSize: 13,
    fontWeight: 600,
    color: "var(--text-primary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  folder: {
    fontSize: 12,
    color: "var(--text-muted)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
  missing: { fontSize: 12, color: "var(--warn)", whiteSpace: "nowrap" } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-secondary)", whiteSpace: "nowrap" } satisfies CSSProperties,
  actions: { display: "inline-flex", alignItems: "center", gap: 2 } satisfies CSSProperties,
} as const;
