import { describe, expect, it } from "vitest";
import type { Result } from "../runtime/run-claude.js";
import { outcomeOf } from "./record.js";

const result = { isError: false } as Result;
const verdict = (score: number) => ({ results: [], passed: 0, total: 1, score });

describe("outcomeOf", () => {
  it.each([
    ["a judge that gave no verdict is a fail", { result, judgeFailed: true, threshold: 1 }, false],
    ["a failed grounding gate is a fail", { result, grounded: 0.5, threshold: 1 }, false],
    ["a score under the threshold is a fail", { result, verdict: verdict(0.5), threshold: 1 }, false],
    ["a score at the threshold passes", { result, verdict: verdict(1), threshold: 1 }, true],
    ["without a judge the run itself decides", { result }, true],
    ["a run that ended with an error is a fail", { result: { isError: true } as Result }, false],
  ])("%s", (_name, data, expected) => {
    expect(outcomeOf(data)).toBe(expected);
  });
});
