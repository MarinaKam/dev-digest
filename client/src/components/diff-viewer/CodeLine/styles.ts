import type { CSSProperties } from "react";
import type { Line } from "../helpers";
import { lineRowFor } from "../styles";

/** 3px left bar in the severity colour, over the row's left edge. */
export function barFor(color: string): CSSProperties {
  return { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: color };
}

/** The line a link points at: an accent frame, and a stop below the sticky PR header when scrolled to. */
export const targetRowStyle: CSSProperties = {
  boxShadow: "inset 0 0 0 1px var(--accent)",
  scrollMarginTop: "var(--pr-header-h, 0px)",
};

/** Row style per line kind, plus the highlight and the scroll hook (`data-target-line`) on the target line. */
export function rowPropsFor(ln: Line, highlighted?: boolean): { style: CSSProperties; "data-target-line"?: number } {
  if (!highlighted) return { style: lineRowFor(ln.kind) };
  return { style: { ...lineRowFor(ln.kind), ...targetRowStyle }, "data-target-line": ln.newNo };
}
