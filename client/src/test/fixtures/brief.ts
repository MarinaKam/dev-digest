/**
 * Test fixtures for the PR Brief DTOs, each parsed with its shared Zod
 * contract (a field the API does not send throws when the fixture is built).
 */
import { BriefView, PrBrief } from "@devdigest/shared";

export const BRIEF_HEAD_SHA = "abc123def456";

export function makePrBrief(overrides: Partial<PrBrief> = {}): PrBrief {
  return PrBrief.parse({
    summary: "Adds a rate limiter to the pulls routes.",
    risks: [
      {
        kind: "behavior",
        title: "Limiter blocks bursts",
        explanation: "Clients that poll quickly now receive 429.",
        severity: "medium",
        file_refs: ["src/routes/pulls.ts"],
      },
    ],
    review_focus: [
      { file: "src/routes/pulls.ts", line: 12, reason: "The limit is applied here." },
    ],
    intent: { intent: "Protect the API.", in_scope: ["rate limit"], out_of_scope: [] },
    blast_summary: "2 callers in 1 endpoint.",
    missing: [],
    head_sha: BRIEF_HEAD_SHA,
    generated_at: "2026-12-06T10:00:00.000Z",
    model: "claude-sonnet-4-5",
    tokens_in: 1200,
    tokens_out: 300,
    cost_usd: 0.01,
    ...overrides,
  });
}

export function makeBriefView(overrides: Partial<BriefView> = {}): BriefView {
  return BriefView.parse({
    status: "ready",
    brief: makePrBrief(),
    stale: false,
    current_head_sha: BRIEF_HEAD_SHA,
    last_error: null,
    ...overrides,
  });
}
