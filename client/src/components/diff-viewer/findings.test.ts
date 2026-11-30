import { describe, expect, it } from "vitest";
import { makeFinding } from "@/test/fixtures/smart-diff";
import { SEVERITY_LABEL_KEY, findingKey, partitionFindings, topSeverity } from "./findings";

describe("partitionFindings", () => {
  it("anchors a finding on a rendered RIGHT line and keeps the rest as unanchored, dropping nothing", () => {
    const onLine = makeFinding({ id: "on", start_line: 11 });
    const missingLine = makeFinding({ id: "missing", start_line: 99 });
    const deletedOnly = makeFinding({ id: "deleted", start_line: 5 });
    // Line 5 exists only on the old side of the patch, so only LEFT:5 is rendered.
    const rendered = new Set(["RIGHT:11", "LEFT:5"]);

    const { byKey, unanchored } = partitionFindings([onLine, missingLine, deletedOnly], rendered);

    expect(byKey.get("RIGHT:11")?.map((f) => f.id)).toEqual(["on"]);
    expect(unanchored.map((f) => f.id)).toEqual(["missing", "deleted"]);
    expect([...byKey.keys()]).toEqual(["RIGHT:11"]);
  });

  it("lists the most severe finding first on a shared line and keeps equal severities in order", () => {
    const first = makeFinding({ id: "w1", severity: "WARNING", start_line: 3 });
    const second = makeFinding({ id: "w2", severity: "WARNING", start_line: 3 });
    const blocker = makeFinding({ id: "c", severity: "CRITICAL", start_line: 3 });

    const { byKey } = partitionFindings([first, second, blocker], new Set([findingKey(first)]));

    expect(byKey.get("RIGHT:3")?.map((f) => f.id)).toEqual(["c", "w1", "w2"]);
  });
});

describe("topSeverity", () => {
  it("returns CRITICAL over WARNING, and null for no findings", () => {
    const warning = makeFinding({ severity: "WARNING" });
    const critical = makeFinding({ severity: "CRITICAL" });
    const suggestion = makeFinding({ severity: "SUGGESTION" });

    expect(topSeverity([suggestion, warning, critical])).toBe("CRITICAL");
    expect(topSeverity([suggestion, warning])).toBe("WARNING");
    expect(topSeverity([])).toBeNull();
  });
});

describe("SEVERITY_LABEL_KEY", () => {
  it("maps every severity to its label key", () => {
    expect(SEVERITY_LABEL_KEY).toEqual({
      CRITICAL: "blocker",
      WARNING: "warning",
      SUGGESTION: "suggestion",
    });
  });
});
