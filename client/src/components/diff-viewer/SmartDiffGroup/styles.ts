import type { CSSProperties } from "react";

/** Fixed height of the sticky group header; published as `--diff-group-h` so scroll targets can clear it. */
export const GROUP_HEADER_H = 32;

/** Co-located styles for SmartDiffGroup (values from the course design). */
export const sg = {
  block: { marginBottom: 18, "--diff-group-h": `${GROUP_HEADER_H}px` } as CSSProperties,
  header: {
    display: "flex",
    alignItems: "center",
    gap: 9,
    width: "100%",
    height: GROUP_HEADER_H,
    boxSizing: "border-box",
    padding: "0",
    marginBottom: 8,
    border: "none",
    background: "var(--bg-primary)",
    font: "inherit",
    color: "inherit",
    textAlign: "left",
    cursor: "pointer",
    position: "sticky",
    top: "var(--pr-header-h, 0px)",
    zIndex: 4,
  } satisfies CSSProperties,
  headerEmpty: { cursor: "default" } satisfies CSSProperties,
  square: { width: 8, height: 8, borderRadius: 2, flexShrink: 0 } satisfies CSSProperties,
  label: { fontSize: 12.5, fontWeight: 700, color: "var(--text-primary)" } satisfies CSSProperties,
  desc: { fontSize: 11.5, color: "var(--text-muted)" } satisfies CSSProperties,
  right: { marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  flagged: { display: "inline-flex", alignItems: "center", gap: 5 } satisfies CSSProperties,
  flaggedDot: {
    width: 6,
    height: 6,
    borderRadius: "50%",
    background: "var(--crit)",
  } satisfies CSSProperties,
  flaggedCount: { fontSize: 11, fontWeight: 600, color: "var(--crit)" } satisfies CSSProperties,
  count: { fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  files: { display: "flex", flexDirection: "column", gap: 8 } satisfies CSSProperties,
};
