import { useEffect, useRef, useState } from "react";
import type { PrFile } from "@devdigest/shared";
import { AUTO_EXPAND_MAX_LINES } from "../../constants";
import type { Line } from "../../helpers";
import { isTargetLine, type DiffTarget } from "../helpers";
import { useScrollToTarget } from "./useScrollToTarget";

/**
 * Open state and target handling of one FileCard: the card starts open when
 * small or when it is the target, re-opens when a link points at it later, and
 * scrolls to the target. `lineShown` is false when no line of the range is among the parsed lines.
 */
export function useTargetCard(file: PrFile, lines: readonly Line[], target: DiffTarget | undefined) {
  const isTarget = target?.path === file.path;
  const targetLine = isTarget ? (target?.line ?? null) : null;
  const [open, setOpen] = useState(isTarget || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES);
  const cardRef = useRef<HTMLDivElement>(null);
  const range = isTarget && target ? target : null;
  const lineIndex = range ? lines.findIndex((ln) => isTargetLine(ln, range)) : -1;
  const lineShown = lineIndex >= 0;

  // A link that points here after mount opens the card; a later manual collapse stays.
  useEffect(() => {
    if (isTarget) setOpen(true);
  }, [isTarget]);
  useScrollToTarget(cardRef, isTarget && open, targetLine, lineIndex);

  return { isTarget, range, targetLine, lineShown, open, setOpen, cardRef };
}
