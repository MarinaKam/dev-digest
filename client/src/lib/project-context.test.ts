import { describe, it, expect } from "vitest";
import { makeContextDoc } from "@/test/fixtures/context";
import {
  SOFT_CAP_TOKENS,
  buildDocRows,
  filterDocRows,
  formatAgeShort,
  formatCompactTokens,
  moveAttached,
  reorderAttached,
  runTokenTotals,
  splitDocPath,
  toggleAttached,
} from "./project-context";

const doc = (path: string, tokens = 10) => makeContextDoc({ path, tokens });

describe("formatCompactTokens", () => {
  it.each([
    [0, "0"],
    [999, "999"],
    [1000, "1k"],
    [4000, "4k"],
    [4200, "4.2k"],
    [4249, "4.2k"],
    [12000, "12k"],
  ])("%i -> %s", (n, text) => {
    expect(formatCompactTokens(n)).toBe(text);
  });
});

describe("formatAgeShort", () => {
  it.each([
    [30_000, "30s"],
    [5 * 60_000, "5m"],
    [2 * 3_600_000, "2h"],
    [3 * 86_400_000, "3d"],
    [-5, "0s"],
  ])("%i ms -> %s", (ms, text) => {
    expect(formatAgeShort(ms)).toBe(text);
  });
});

describe("splitDocPath", () => {
  it("splits the name from the folder with a trailing slash", () => {
    expect(splitDocPath("specs/a/b.md")).toEqual({ name: "b.md", folder: "specs/a/" });
  });
  it("has an empty folder at the root", () => {
    expect(splitDocPath("README.md")).toEqual({ name: "README.md", folder: "" });
  });
});

describe("buildDocRows", () => {
  const docs = [doc("specs/b.md"), doc("docs/a.md"), doc("specs/a.md")];

  it("lists attached rows first in stored order, then the rest by path", () => {
    const rows = buildDocRows(docs, ["specs/b.md", "docs/a.md"]);
    expect(rows.map((r) => r.path)).toEqual(["specs/b.md", "docs/a.md", "specs/a.md"]);
    expect(rows.map((r) => r.attached)).toEqual([true, true, false]);
  });

  it("flags an attached path that is not in the listing as missing", () => {
    const rows = buildDocRows(docs, ["specs/gone.md"]);
    expect(rows[0]).toMatchObject({ path: "specs/gone.md", attached: true, missing: true, kind: null, tokens: 0 });
    expect(rows.slice(1).every((r) => !r.missing)).toBe(true);
  });

  it("does not repeat a path stored twice", () => {
    expect(buildDocRows(docs, ["specs/a.md", "specs/a.md"]).filter((r) => r.path === "specs/a.md")).toHaveLength(1);
  });
});

describe("filterDocRows", () => {
  const rows = buildDocRows([doc("specs/api/Auth.md"), doc("docs/guide.md")], []);

  it("matches the file name case-insensitively", () => {
    expect(filterDocRows(rows, "AUTH").map((r) => r.path)).toEqual(["specs/api/Auth.md"]);
  });
  it("matches the folder", () => {
    expect(filterDocRows(rows, "SPECS/").map((r) => r.path)).toEqual(["specs/api/Auth.md"]);
  });
  it("keeps everything for an empty query and nothing for no match", () => {
    expect(filterDocRows(rows, "  ")).toHaveLength(2);
    expect(filterDocRows(rows, "zzz")).toEqual([]);
  });
});

describe("toggleAttached", () => {
  it("appends a new path at the end", () => {
    expect(toggleAttached(["a", "b"], "c")).toEqual(["a", "b", "c"]);
  });
  it("removes an attached path", () => {
    expect(toggleAttached(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });
});

describe("moveAttached", () => {
  it("moves a path up and down", () => {
    expect(moveAttached(["a", "b", "c"], "b", -1)).toEqual(["b", "a", "c"]);
    expect(moveAttached(["a", "b", "c"], "b", 1)).toEqual(["a", "c", "b"]);
  });
  it("leaves the list at the ends and for an unknown path, without mutating", () => {
    const paths = ["a", "b"];
    expect(moveAttached(paths, "a", -1)).toEqual(["a", "b"]);
    expect(moveAttached(paths, "b", 1)).toEqual(["a", "b"]);
    expect(moveAttached(paths, "x", 1)).toEqual(["a", "b"]);
    expect(paths).toEqual(["a", "b"]);
  });
});

describe("reorderAttached", () => {
  it("puts the dragged path where the target is", () => {
    expect(reorderAttached(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(reorderAttached(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
  });
  it("ignores an unknown path or a drop on itself", () => {
    expect(reorderAttached(["a", "b"], "x", "a")).toEqual(["a", "b"]);
    expect(reorderAttached(["a", "b"], "a", "a")).toEqual(["a", "b"]);
  });
});

describe("runTokenTotals", () => {
  const docs = [doc("a.md", 120), doc("b.md", 197), doc("c.md", 50)];

  it("adds the agent's documents and the inherited one (120 + 197 + 50)", () => {
    expect(runTokenTotals(["a.md", "b.md"], [{ path: "c.md" }], docs)).toEqual({
      total: 367,
      fromAgent: 317,
      fromSkills: 50,
    });
  });

  it("counts a path held by the agent and a skill once, and a path two skills inherit once", () => {
    expect(runTokenTotals(["a.md"], [{ path: "a.md" }, { path: "c.md" }, { path: "c.md" }], docs)).toEqual({
      total: 170,
      fromAgent: 120,
      fromSkills: 50,
    });
  });

  it("ignores paths that are not in the listing", () => {
    expect(runTokenTotals(["gone.md"], [{ path: "gone2.md" }], docs)).toEqual({ total: 0, fromAgent: 0, fromSkills: 0 });
  });

  it("exposes the soft cap", () => {
    expect(SOFT_CAP_TOKENS).toBe(4000);
  });
});
