import { describe, it, expect } from "vitest";
import { multiAgentEstimate, formatMultiAgentCost } from "./multiAgentEstimate";

const history = [
  { agent_id: "a", est_duration_ms: 100, est_cost_usd: 0, has_history: true },
  { agent_id: "b", est_duration_ms: 200, est_cost_usd: 0.2, has_history: true },
  { agent_id: "c", est_duration_ms: null, est_cost_usd: null, has_history: false },
];
describe("selected-agent estimates", () => {
  it("uses parallel max and cost sum, independently of selection order", () => {
    for (const ids of [["a", "b"], ["b", "a"]]) {
      // Parallel work uses the longest duration and adds known costs including free work.
      expect(multiAgentEstimate(ids, history)).toEqual({ durationMs: 200, costUsd: 0.2, missingDuration: 0, missingCost: 0 });
    }
  });
  it("keeps missing metrics explicit and does not invent zero history", () => {
    // Partial estimates retain a known free cost while counting the missing participant.
    expect(multiAgentEstimate(["a", "c"], history)).toEqual({ durationMs: 100, costUsd: 0, missingDuration: 1, missingCost: 1 });
    // An absent history row is as unknown as an explicit null metric.
    expect(multiAgentEstimate(["missing"], history)).toEqual({ durationMs: null, costUsd: null, missingDuration: 1, missingCost: 1 });
    // Empty selection does not imply a free measured run.
    expect(multiAgentEstimate([], history)).toEqual({ durationMs: null, costUsd: null, missingDuration: 0, missingCost: 0 });
  });
});

it("keeps tiny nonzero prices distinct from free and unknown", () => {
  // A real charge must not look like a free run.
  expect(formatMultiAgentCost(0.00005)).toBe("$0.00005");
  // Free is a known price; unknown is no price evidence.
  expect([formatMultiAgentCost(0), formatMultiAgentCost(null)]).toEqual(["$0.00", "—"]);
});
