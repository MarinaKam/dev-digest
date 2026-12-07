import { useEffect, type RefObject } from "react";

/** A target among the first lines of the card is shown with the card header, not centred on its own. */
export const EARLY_LINE_INDEX = 5;

/**
 * Once the target card is open and rendered, bring the target into view. An
 * early line (or none shown) scrolls to the card, so the file name and the
 * highlighted line are both visible; a later line is centred, away from the
 * sticky PR and group headers. The card's scroll margin clears both bars.
 */
export function useScrollToTarget(
  card: RefObject<HTMLDivElement | null>,
  active: boolean,
  line: number | null,
  lineIndex = -1,
): void {
  useEffect(() => {
    const root = card.current;
    if (!active || !root) return;
    const row = line === null ? null : root.querySelector<HTMLElement>(`[data-target-line="${line}"]`);
    if (row && lineIndex >= EARLY_LINE_INDEX) row.scrollIntoView({ block: "center" });
    else root.scrollIntoView({ block: "start" });
  }, [active, line, lineIndex, card]);
}
