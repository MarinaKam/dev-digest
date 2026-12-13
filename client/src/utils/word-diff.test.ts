import { describe, it, expect } from "vitest";
import { wordDiff, type DiffPart } from "./word-diff";

const join = (parts: DiffPart[], ...kinds: string[]) =>
  parts.filter((p) => kinds.includes(p.kind)).map((p) => p.text).join("");

describe("wordDiff", () => {
  it("rebuilds the new text from kept+added and the old from kept+removed", () => {
    const a = "You are a careful reviewer.\nReport bugs only.";
    const b = "You are a strict reviewer.\nReport bugs and risks only.\nBe brief.";
    const parts = wordDiff(a, b);
    expect(join(parts, "kept", "added")).toBe(b);
    expect(join(parts, "kept", "removed")).toBe(a);
    expect(parts.some((p) => p.kind === "added")).toBe(true);
    expect(parts.some((p) => p.kind === "removed")).toBe(true);
  });

  it("marks only the changed word", () => {
    const parts = wordDiff("a b c", "a x c");
    expect(parts.filter((p) => p.kind === "removed").map((p) => p.text)).toEqual(["b"]);
    expect(parts.filter((p) => p.kind === "added").map((p) => p.text)).toEqual(["x"]);
  });

  it("returns one kept part for equal text and none for two empty texts", () => {
    expect(wordDiff("same", "same")).toEqual([{ kind: "kept", text: "same" }]);
    expect(wordDiff("", "")).toEqual([]);
  });

  it("handles an empty side", () => {
    expect(wordDiff("", "new text")).toEqual([{ kind: "added", text: "new text" }]);
    expect(wordDiff("old", "")).toEqual([{ kind: "removed", text: "old" }]);
  });

  it("falls back to whole lines above 4,000,000 table cells", () => {
    const lines = (n: number, tag: string) =>
      Array.from({ length: n }, (_, i) => `${tag}${i} w`).join("\n");
    const a = `head\n${lines(1500, "a")}\ntail`;
    const b = `head\n${lines(1500, "b")}\ntail`;
    const parts = wordDiff(a, b);
    expect(join(parts, "kept", "added")).toBe(b);
    expect(join(parts, "kept", "removed")).toBe(a);
    expect(parts.map((p) => p.kind)).toEqual(["kept", "removed", "added", "kept"]);
  });
});
