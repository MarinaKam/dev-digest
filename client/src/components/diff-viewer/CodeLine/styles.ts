import type { CSSProperties } from "react";

/** 3px left bar in the severity colour, over the row's left edge. */
export function barFor(color: string): CSSProperties {
  return { position: "absolute", left: 0, top: 0, bottom: 0, width: 3, background: color };
}
