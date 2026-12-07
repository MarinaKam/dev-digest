import { useEffect, type RefObject } from "react";

/**
 * Once the target card is open and rendered, bring the target line row into
 * view; when there is no such row (no line, or it is outside the shown lines)
 * bring the card itself into view. Scroll margins keep both under the sticky header.
 */
export function useScrollToTarget(card: RefObject<HTMLDivElement | null>, active: boolean, line: number | null): void {
  useEffect(() => {
    const root = card.current;
    if (!active || !root) return;
    const row = line === null ? null : root.querySelector<HTMLElement>(`[data-target-line="${line}"]`);
    (row ?? root).scrollIntoView({ block: "start" });
  }, [active, line, card]);
}
