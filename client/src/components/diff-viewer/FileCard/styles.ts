import type { CSSProperties } from "react";
import { s } from "../styles";

/** Co-located styles for FileCard's finding dot. */
export const fc = {
  /** Path + dot share the flexible slot, so the dot sits right after the path. */
  pathWrap: { flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
  pathText: { ...s.filePath, flex: "0 1 auto" } satisfies CSSProperties,
  dot: {
    width: 6,
    height: 6,
    borderRadius: 99,
    background: "var(--crit)",
    flexShrink: 0,
  } satisfies CSSProperties,
} as const;
