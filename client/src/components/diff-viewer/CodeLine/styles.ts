import type { CSSProperties } from "react";
import type { Line } from "../helpers";
import { lineRowFor } from "../styles";

/** 3px left bar in the severity colour, over the row's left edge. */
export function barFor(color: string): CSSProperties {
  return { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: color };
}

/**
 * The line a link points at: an accent left bar plus an accent tint layered over the kind background
 * (the green/red base stays visible), and a stop below the sticky headers when scrolled to.
 */
export function targetRowStyle(color: string): CSSProperties {
  const tint = color === "var(--accent)" ? "var(--accent-bg)" : `color-mix(in srgb, ${color} 15%, transparent)`;
  return {
    boxShadow: `inset 3px 0 0 ${color}`,
    backgroundImage: `linear-gradient(${tint}, ${tint})`,
    scrollMarginTop: "calc(var(--pr-header-h, 0px) + var(--diff-group-h, 0px) + 8px)",
  };
}

/** Row style per line kind, plus the highlight and the scroll hook (`data-target-line`) on the target line. */
export function rowPropsFor(ln: Line, highlighted?: boolean, color = "var(--accent)"): { style: CSSProperties; "data-target-line"?: number } {
  if (!highlighted) return { style: lineRowFor(ln.kind) };
  // `background` is a shorthand: split it so `backgroundImage` does not clash with it on re-render.
  const { background, ...row } = lineRowFor(ln.kind);
  return { style: { ...row, backgroundColor: String(background),...targetRowStyle(color) }, "data-target-line": ln.newNo };
}
