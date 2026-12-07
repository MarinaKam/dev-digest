import type { CSSProperties } from "react";

export const s = {
  /** One block, so the page body's flex gap does not stack on the section margins. */
  root: { minWidth: 0 } satisfies CSSProperties,
  row: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fit, minmax(420px, 1fr))",
    gap: 18,
    alignItems: "stretch",
    marginTop: 18,
  } satisfies CSSProperties,
  /** A grid cell: its card stretches to the row height; long paths wrap inside it. */
  column: { minWidth: 0, display: "grid", overflowWrap: "anywhere" } satisfies CSSProperties,
  /**
   * Right column: contributes only its min height to the row, so the left column sets the
   * row height; the cell stretches to it and scrolls when the card is taller. The 240px floor
   * keeps it visible when the row collapses to one column (no breakpoint in this layout).
   */
  scrollCell: {
    minWidth: 0,
    display: "grid",
    height: 0,
    minHeight: "max(240px, 100%)",
    overflowY: "auto",
    overflowX: "hidden",
    overflowWrap: "anywhere",
    scrollbarWidth: "thin",
  } satisfies CSSProperties,
  description: { marginTop: 18 } satisfies CSSProperties,
  descriptionBox: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: 18,
    fontSize: 14,
    color: "var(--text-secondary)",
    whiteSpace: "pre-wrap",
    lineHeight: 1.55,
  } satisfies CSSProperties,
} as const;
