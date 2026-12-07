import { describe, expect, it } from "vitest";
import { makeFinding, makeReview } from "@/test/fixtures/smart-diff";
import { errorKey, pickLatestReview, shortSha } from "./helpers";

describe("pickLatestReview", () => {
  it("takes the newest completed kind:review across agents by created_at and counts like the Agent runs tab", () => {
    const reviews = [
      makeReview({ id: "old", verdict: "approve", score: 90, created_at: "2026-11-28T09:00:00.000Z" }),
      makeReview({
        id: "new",
        agent_id: "a2",
        verdict: "request_changes",
        score: 40,
        created_at: "2026-11-28T11:00:00.000Z",
        findings: [
          makeFinding({ id: "f1", severity: "CRITICAL" }),
          makeFinding({ id: "f2", severity: "CRITICAL", dismissed_at: "2026-11-28T12:00:00.000Z" }),
          makeFinding({ id: "f3", severity: "WARNING" }),
        ],
      }),
      // newer but a summary, and newer still without a verdict: neither counts
      makeReview({ id: "sum", kind: "summary", created_at: "2026-11-28T13:00:00.000Z" }),
      makeReview({ id: "running", verdict: null, created_at: "2026-11-28T14:00:00.000Z" }),
    ];
    expect(pickLatestReview(reviews)).toEqual({
      verdict: "request_changes",
      score: 40,
      findingsCount: 3,
      blockers: 1,
    });
  });

  it("returns null without a completed review", () => {
    expect(pickLatestReview([])).toBeNull();
    expect(pickLatestReview([makeReview({ kind: "summary" })])).toBeNull();
  });
});

describe("shortSha / errorKey", () => {
  it("cuts the sha to 7 characters and maps unknown codes to unknown", () => {
    expect(shortSha("abc123def456")).toBe("abc123d");
    expect(errorKey("llm_failed")).toBe("llm_failed");
    expect(errorKey("weird")).toBe("unknown");
    expect(errorKey(null)).toBe("unknown");
  });
});
