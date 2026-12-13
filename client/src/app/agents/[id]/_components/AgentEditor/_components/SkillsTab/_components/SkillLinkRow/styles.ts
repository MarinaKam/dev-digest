import type { CSSProperties } from "react";

export const s = {
  row: (linked: boolean, dimmed: boolean, dragOver: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "9px 12px",
    borderRadius: 8,
    border: `1px solid ${dragOver ? "var(--accent)" : "var(--border)"}`,
    background: linked ? "var(--bg-elevated)" : "transparent",
    opacity: dimmed ? 0.55 : 1,
  }),
  handle: (draggable: boolean): CSSProperties => ({
    display: "grid",
    placeItems: "center",
    color: "var(--text-muted)",
    cursor: draggable ? "grab" : "default",
    visibility: draggable ? "visible" : "hidden",
  }),
  name: { fontSize: 13, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" } satisfies CSSProperties,
  off: { fontSize: 11, color: "var(--warn)" } satisfies CSSProperties,
} as const;
