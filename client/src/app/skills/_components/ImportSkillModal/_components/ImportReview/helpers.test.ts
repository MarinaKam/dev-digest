import { describe, expect, it } from "vitest";
import { SKILL_VERSION_NOTE_MAX } from "../../../constants";
import { fitVersionNote } from "./helpers";

describe("fitVersionNote", () => {
  it("keeps a note within the limit unchanged", () => {
    const note = "x".repeat(SKILL_VERSION_NOTE_MAX);
    expect(fitVersionNote(note)).toBe(note);
  });

  it("cuts a longer note to the limit, ending with an ellipsis", () => {
    const fitted = fitVersionNote("x".repeat(SKILL_VERSION_NOTE_MAX + 10));
    expect(fitted).toHaveLength(SKILL_VERSION_NOTE_MAX);
    expect(fitted.endsWith("…")).toBe(true);
  });
});
