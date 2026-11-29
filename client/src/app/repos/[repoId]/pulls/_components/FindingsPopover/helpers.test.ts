import { describe, expect, it } from "vitest";
import { MAX_PANEL_HEIGHT, PANEL_WIDTH, TRIGGER_GAP, VIEWPORT_MARGIN } from "./constants";
import { findingLocation, placeAround } from "./helpers";

const rect = (top: number, left: number, height = 20) =>
  ({ top, left, bottom: top + height, right: left + 60, width: 60, height }) as DOMRect;
const VIEWPORT = { width: 1200, height: 800 };

describe("placeAround", () => {
  it("puts the list under a trigger with room below", () => {
    const place = placeAround(rect(100, 300), VIEWPORT);
    expect(place.wrapper).toEqual({ top: 120, left: 300, paddingTop: TRIGGER_GAP });
    expect(place.maxHeight).toBe(MAX_PANEL_HEIGHT);
  });

  it("puts the list above a trigger near the bottom edge, no taller than the room there", () => {
    const place = placeAround(rect(700, 300), VIEWPORT);
    expect(place.wrapper).toEqual({ bottom: 100, left: 300, paddingBottom: TRIGGER_GAP });
    expect(place.maxHeight).toBe(MAX_PANEL_HEIGHT);
  });

  it("keeps the list inside the viewport horizontally", () => {
    expect(placeAround(rect(100, 1150), VIEWPORT).wrapper.left).toBe(VIEWPORT.width - PANEL_WIDTH - VIEWPORT_MARGIN);
    expect(placeAround(rect(100, 0), VIEWPORT).wrapper.left).toBe(VIEWPORT_MARGIN);
  });
});

describe("findingLocation", () => {
  it("prints one line or a range", () => {
    expect(findingLocation({ file: "a.ts", start_line: 3, end_line: 3 })).toBe("a.ts:3");
    expect(findingLocation({ file: "a.ts", start_line: 3, end_line: 9 })).toBe("a.ts:3-9");
  });
});
