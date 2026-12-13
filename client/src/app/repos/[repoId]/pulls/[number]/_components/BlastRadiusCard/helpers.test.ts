import { describe, expect, it } from "vitest";
import { makeBlast, makeDownstream } from "@/test/fixtures/blast";
import { linkFactory, parseView, showNoDownstream, totalCallers } from "./helpers";

const empty = { downstream: [makeDownstream({ callers: [] })] };

describe("showNoDownstream", () => {
  it("is true only for a full, non-degraded index without callers", () => {
    expect(showNoDownstream(makeBlast(empty))).toBe(true);
  });
  it("is false when callers exist", () => {
    expect(showNoDownstream(makeBlast())).toBe(false);
  });
  it("is false for a partial index", () => {
    expect(showNoDownstream(makeBlast({ ...empty, index_status: "partial" }))).toBe(false);
  });
  it("is false when degraded, even at status full", () => {
    expect(showNoDownstream(makeBlast({ ...empty, degraded: true, reason: "read_error" }))).toBe(false);
  });
});

describe("totalCallers", () => {
  it("sums callers over all symbols", () => {
    expect(totalCallers(makeBlast())).toBe(5);
  });
});

describe("parseView", () => {
  it("defaults to the tree", () => {
    expect(parseView(null)).toBe("tree");
    expect(parseView("bogus")).toBe("tree");
    expect(parseView("graph")).toBe("graph");
  });
});

describe("linkFactory", () => {
  it("pins the link to the indexed sha and the exact line", () => {
    expect(linkFactory("o/r", "abc", "head")("src/a.ts", 7)).toBe("https://github.com/o/r/blob/abc/src/a.ts#L7");
  });
  it("falls back to the head sha", () => {
    expect(linkFactory("o/r", null, "head")("a.ts", 1)).toBe("https://github.com/o/r/blob/head/a.ts#L1");
  });
  it("is undefined without a repo or any sha", () => {
    expect(linkFactory(undefined, "abc", "h")("a.ts", 1)).toBeUndefined();
    expect(linkFactory("o/r", null, null)("a.ts", 1)).toBeUndefined();
  });
});
