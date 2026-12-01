import type { CSSProperties } from "react";

/** Right-side severity label of an anchored line. */
export function labelFor(color: string): CSSProperties {
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    paddingRight: 10,
    fontSize: 10.5,
    color,
    fontWeight: 600,
    flexShrink: 0,
  };
}
