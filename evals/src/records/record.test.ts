import { describe, expect, it } from "vitest";
import type { Result } from "../runtime/run-claude.js";
import { outcomeOf, recordRow } from "./record.js";

const result = { isError: false } as Result;
const verdict = (score: number) => ({ results: [], passed: 0, total: 1, score });

describe("outcomeOf", () => {
  it.each([
    ["a judge that gave no verdict is a fail", { result, judgeFailed: true, threshold: 1 }, false],
    ["a failed grounding gate is a fail", { result, grounded: 0.5, threshold: 1 }, false],
    ["a score under the threshold is a fail", { result, verdict: verdict(0.5), threshold: 1 }, false],
    ["a score at the threshold passes", { result, verdict: verdict(1), threshold: 1 }, true],
    ["without a judge the run itself decides", { result }, true],
    ["a workflow case whose assertions failed is a fail", { result, assertionsFailed: true }, false],
    ["an indicative miss stays a pass", { result, indicativeMiss: true, assertionsFailed: false }, true],
    ["a run that ended with an error is a fail", { result: { isError: true } as Result }, false],
  ])("%s", (_name, data, expected) => {
    expect(outcomeOf(data)).toBe(expected);
  });
});

describe("recordRow", () => {
  const full = { result: { isError: false, metrics: {}, toolsUsed: [], subagents: [], skillsInvoked: [], filesRead: [], text: "" } as unknown as Result };
  const meta = { tier: "skills" as const, artifact: "unit-testing", fingerprint: "abc" };

  it("stores tier, artifact, models and the fingerprint taken at the start", () => {
    const row = recordRow("a case", { ...full, meta }, "outputs/x.md");
    expect(row).toMatchObject({ tier: "skills", artifact: "unit-testing", fingerprint: "abc", outcome: true });
    expect(typeof row.model).toBe("string");
    expect(typeof row.judge_model).toBe("string");
  });

  it("marks an indicative miss", () => {
    expect(recordRow("c", { ...full, meta, indicativeMiss: true }, "o")).toMatchObject({ indicative_miss: true, outcome: true });
    expect(recordRow("c", { ...full, meta }, "o")).not.toHaveProperty("indicative_miss");
  });

  it("names a workflow artifact after the eval file when the meta has none", () => {
    // The vitest state of this file has no `.eval.ts` path, so the base name is the file itself.
    const row = recordRow("c", { ...full, meta: { tier: "workflow", fingerprint: "f" } }, "o");
    expect(row.artifact).toBe("record.test.ts");
  });

  it("leaves the new fields out without a meta", () => {
    expect(recordRow("c", full, "o")).not.toHaveProperty("fingerprint");
  });
});
