import { describe, it, expect } from "vitest";
import {
  changeBlocker,
  compareWarnings,
  deltaPoints,
  formatMetric,
  formatRunCost,
  hasMetrics,
  passingCount,
  skillChanges,
} from "./eval-metrics";
import { makeEvalCase, makeEvalRun } from "@/test/fixtures/evals";

const skill = (name: string, body = "b", version = 1) => ({ name, version, description: "", body });

describe("formatMetric / hasMetrics", () => {
  it("formats ratios, null as n/a and non-done runs as a dash", () => {
    expect(formatMetric(0.82)).toBe("82%");
    expect(formatMetric(0)).toBe("0%");
    expect(formatMetric(null)).toBe("n/a");
    expect(formatMetric(0.5, "failed")).toBe("—");
    expect(formatMetric(0.5, "running")).toBe("—");
    expect(formatMetric(null, "done")).toBe("n/a");
    expect(hasMetrics({ status: "partial" })).toBe(true);
    expect(hasMetrics({ status: "failed" })).toBe(false);
  });
});

describe("formatRunCost", () => {
  it("separates unknown, none and incomplete (D-P11)", () => {
    expect(formatRunCost({ cost_usd: null, cost_complete: false })).toEqual({ text: "—", note: "unknown" });
    expect(formatRunCost({ cost_usd: null, cost_complete: true })).toEqual({ text: "—", note: null });
    expect(formatRunCost({ cost_usd: 0.004, cost_complete: false })).toEqual({ text: "$0.004", note: "incomplete" });
    expect(formatRunCost({ cost_usd: 1.234, cost_complete: true })).toEqual({ text: "$1.23", note: null });
  });
});

describe("deltaPoints", () => {
  it("gives +4 points from 0.78 to 0.82 and null for a missing value", () => {
    expect(deltaPoints(0.78, 0.82)).toBe(4);
    expect(deltaPoints(0.82, 0.78)).toBe(-4);
    expect(deltaPoints(null, 0.8)).toBeNull();
    expect(deltaPoints(0.8, undefined)).toBeNull();
  });
});

describe("passingCount", () => {
  it("counts only cases with an outcome (3 passed, 2 failed, 1 never run)", () => {
    const out = (outcome: "passed" | "failed") => ({
      source: "run" as const, run_id: "r", outcome, trials: 1, trials_passed: outcome === "passed" ? 1 : 0, matched: 0, outdated: false,
    });
    const cases = [
      ...[1, 2, 3].map((i) => makeEvalCase({ id: `p${i}`, last_outcome: out("passed") })),
      ...[1, 2].map((i) => makeEvalCase({ id: `f${i}`, last_outcome: out("failed") })),
      makeEvalCase({ id: "n", last_outcome: null }),
    ];
    expect(passingCount(cases)).toEqual({ passed: 3, withOutcome: 5, total: 6 });
  });
});

describe("compareWarnings", () => {
  it("names each reason", () => {
    const a = makeEvalRun({ id: "a", dataset_version: 3, trials: 1 });
    const b = makeEvalRun({ id: "b", dataset_version: 4, trials: 3, status: "partial" });
    expect(compareWarnings(a, a)).toEqual([]);
    expect(compareWarnings(a, b)).toEqual([
      { code: "dataset_version", from: 3, to: 4 },
      { code: "trials", from: 1, to: 3 },
      { code: "partial", runIds: ["b"] },
    ]);
  });
});

describe("changeBlocker", () => {
  it("returns a reason for each case that hides the arrow", () => {
    const run = makeEvalRun();
    expect(changeBlocker(run, null)).toBe("no_previous");
    expect(changeBlocker(makeEvalRun({ status: "partial" }), run)).toBe("latest_not_done");
    expect(changeBlocker(run, makeEvalRun({ status: "failed" }))).toBe("previous_not_done");
    expect(changeBlocker(run, makeEvalRun({ dataset_version: 9 }))).toBe("dataset_version");
    expect(changeBlocker(run, makeEvalRun({ trials: 3 }))).toBe("trials");
    expect(changeBlocker(run, makeEvalRun())).toBeNull();
  });
});

describe("skillChanges", () => {
  it("matches by name into added, removed and changed", () => {
    const r = skillChanges(
      [skill("keep"), skill("gone"), skill("edit", "old")],
      [skill("keep"), skill("new"), skill("edit", "new")],
    );
    expect(r.added.map((s) => s.name)).toEqual(["new"]);
    expect(r.removed.map((s) => s.name)).toEqual(["gone"]);
    expect(r.changed.map((c) => c.name)).toEqual(["edit"]);
  });
});
