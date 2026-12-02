"use client";

import { useCallback, useState } from "react";
import type { GraphColumn } from "../helpers";

/** Hovered node id plus enter/leave handlers; callers get none (tooltip only). */
export function useGraphHover() {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const leave = useCallback(() => setHoveredId(null), []);

  const handlersFor = useCallback(
    (node: { id: string; column: GraphColumn }) =>
      node.column === "caller" ? {} : { onMouseEnter: () => setHoveredId(node.id), onMouseLeave: leave },
    [leave],
  );

  return { hoveredId, handlersFor };
}
