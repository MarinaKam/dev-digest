import type { CSSProperties } from "react";
import type { FindingRecord } from "@devdigest/shared";
import { MAX_PANEL_HEIGHT, MIN_PANEL_HEIGHT, PANEL_WIDTH, TRIGGER_GAP, VIEWPORT_MARGIN } from "./constants";

export interface PanelPlace {
  wrapper: CSSProperties;
  maxHeight: number;
}

/** Where to put the list for a trigger at `rect` in a `viewport`: under it when
    there is room for a useful height, otherwise above it when that side has
    more room. It is kept inside the viewport horizontally and never taller
    than the room on the chosen side. */
export function placeAround(rect: DOMRect, viewport: { width: number; height: number }): PanelPlace {
  const maxLeft = viewport.width - PANEL_WIDTH - VIEWPORT_MARGIN;
  const left = Math.max(VIEWPORT_MARGIN, Math.min(rect.left, maxLeft));
  const roomBelow = viewport.height - rect.bottom - VIEWPORT_MARGIN - TRIGGER_GAP;
  const roomAbove = rect.top - VIEWPORT_MARGIN - TRIGGER_GAP;
  if (roomBelow >= MIN_PANEL_HEIGHT || roomBelow >= roomAbove) {
    return {
      wrapper: { top: rect.bottom, left, paddingTop: TRIGGER_GAP },
      maxHeight: Math.max(0, Math.min(MAX_PANEL_HEIGHT, roomBelow)),
    };
  }
  return {
    wrapper: { bottom: viewport.height - rect.top, left, paddingBottom: TRIGGER_GAP },
    maxHeight: Math.max(0, Math.min(MAX_PANEL_HEIGHT, roomAbove)),
  };
}

/** `file:12` or `file:12-18`. */
export function findingLocation(f: Pick<FindingRecord, "file" | "start_line" | "end_line">): string {
  return f.start_line === f.end_line ? `${f.file}:${f.start_line}` : `${f.file}:${f.start_line}-${f.end_line}`;
}
