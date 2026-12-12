import type { CSSProperties } from "react";
import { s } from "../styles";

/** Co-located styles for FileCard's finding dot. */
export const fc = {
  /** Path + dot share the flexible slot, so the dot sits right after the path. */
  pathWrap: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  pathText: { ...s.filePath, flex: "0 1 auto" } satisfies CSSProperties,
  /** The card is a scroll target: stop below the sticky PR and group headers; accent frame (outer ring + glow, no layout shift). */
  scrollTarget: (color: string): CSSProperties => ({
    scrollMarginTop: "calc(var(--pr-header-h, 0px) + var(--diff-group-h, 0px) + 8px)",
    borderColor: color,
    boxShadow: `0 0 0 2px ${color}, 0 0 0 5px ${color === "var(--accent)" ? "var(--accent-bg)" : `color-mix(in srgb, ${color} 15%, transparent)`}`,
  }),
  note: {
    padding: "8px 12px",
    fontSize: 12,
    color: "var(--text-muted)",
    background: "var(--accent-bg)",
    borderBottom: "1px solid var(--border)",
  } satisfies CSSProperties,
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    background: "var(--crit)",
    flexShrink: 0,
  } satisfies CSSProperties,
} as const;
