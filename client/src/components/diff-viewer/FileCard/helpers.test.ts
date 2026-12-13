import { describe, expect, it } from "vitest";
import type { CommentThread } from "../comments";
import type { Line } from "../helpers";
import { threadsForLine } from "./helpers";

const thread = (id: string) => ({ id }) as unknown as CommentThread;

describe("threadsForLine", () => {
  it("collects the threads on the new and the old side of a context line", () => {
    const matched = new Map([
      ["RIGHT:5", [thread("new")]],
      ["LEFT:4", [thread("old")]],
    ]);
    const ctx = { kind: "ctx", oldNo: 4, newNo: 5, text: "" } as Line;
    expect(threadsForLine(ctx, matched).map((t) => (t as unknown as { id: string }).id)).toEqual(["new", "old"]);
  });

  it("an added line takes only the new side; no threads gives an empty list", () => {
    const matched = new Map([["LEFT:5", [thread("old")]]]);
    const add = { kind: "add", newNo: 5, text: "" } as Line;
    expect(threadsForLine(add, matched)).toEqual([]);
    expect(threadsForLine(add, new Map())).toEqual([]);
  });
});
