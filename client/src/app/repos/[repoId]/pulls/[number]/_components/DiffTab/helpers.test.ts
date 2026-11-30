import { describe, expect, it } from "vitest";
import { makePrFile, makeSmartDiff, makeSmartFile } from "@/test/fixtures/smart-diff";
import { flaggedPaths, toViewerGroups } from "./helpers";

const FILES = ["a.ts", "b.ts", "c.ts", "d.ts"].map((path) => makePrFile({ path }));

describe("toViewerGroups", () => {
  it("keeps the GitHub order inside a group, whatever order the server lists the files in", () => {
    const smart = makeSmartDiff({
      core: [makeSmartFile("c.ts"), makeSmartFile("a.ts"), makeSmartFile("d.ts"), makeSmartFile("b.ts")],
    });

    const core = toViewerGroups(smart, FILES).find((g) => g.role === "core");

    expect(core?.files.map((f) => f.path)).toEqual(["a.ts", "b.ts", "c.ts", "d.ts"]);
  });

  it("puts a file the server did not return into core, after the files already there", () => {
    const smart = makeSmartDiff({ core: [makeSmartFile("a.ts")], docs: [makeSmartFile("b.ts")] });

    const groups = toViewerGroups(smart, FILES);

    expect(groups.find((g) => g.role === "core")?.files.map((f) => f.path)).toEqual(["a.ts", "c.ts", "d.ts"]);
    expect(groups.find((g) => g.role === "docs")?.files.map((f) => f.path)).toEqual(["b.ts"]);
  });

  it("skips a path the PR does not have", () => {
    const smart = makeSmartDiff({ core: [makeSmartFile("ghost.ts"), makeSmartFile("a.ts")] });

    const core = toViewerGroups(smart, FILES).find((g) => g.role === "core");

    expect(core?.files.map((f) => f.path)).not.toContain("ghost.ts");
  });

  it("counts files with findings, not finding lines", () => {
    const smart = makeSmartDiff({
      core: [makeSmartFile("a.ts", [3, 4, 5]), makeSmartFile("b.ts", [9]), makeSmartFile("c.ts")],
    });

    const core = toViewerGroups(smart, FILES).find((g) => g.role === "core");

    expect(core?.flaggedCount).toBe(2);
  });
});

describe("flaggedPaths", () => {
  it("lists only the files that have finding lines, and nothing before the data loads", () => {
    const smart = makeSmartDiff({
      core: [makeSmartFile("a.ts", [1, 2]), makeSmartFile("b.ts")],
      tests: [makeSmartFile("c.ts", [7])],
    });

    expect([...flaggedPaths(smart)].sort()).toEqual(["a.ts", "c.ts"]);
    expect(flaggedPaths(undefined).size).toBe(0);
  });
});
