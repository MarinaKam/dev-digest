/**
 * Test fixtures for a review run: one row of `GET /pulls/:id/runs`
 * (`RunSummary`) and the stored trace of `GET /runs/:id/trace` (`RunTrace`),
 * each parsed with its shared Zod contract.
 */
import { RunSummary, RunTrace } from "@devdigest/shared";

export const RUN_ID = "1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed";

export function makeRun(overrides: Partial<RunSummary> = {}): RunSummary {
  return RunSummary.strict().parse({
    run_id: RUN_ID,
    agent_id: "6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b",
    agent_name: "Security",
    provider: "openai",
    model: "gpt-4.1",
    status: "done",
    error: null,
    duration_ms: 8200,
    tokens_in: 12000,
    tokens_out: 1500,
    cost_usd: 0.0123,
    findings_count: 2,
    grounding: "2/2 passed",
    ran_at: "2026-11-28T10:00:00.000Z",
    score: 82,
    blockers: 0,
    ...overrides,
  });
}

export function makeRunTrace(overrides: Partial<RunTrace> = {}): RunTrace {
  return RunTrace.strict().parse({
    config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
    stats: {
      duration_ms: 8200,
      tokens_in: 12000,
      tokens_out: 1500,
      cost_usd: 0.0123,
      findings: 2,
      grounding: "2/2 passed",
    },
    prompt_assembly: {
      system: "You are a reviewer.",
      skills: "### skill",
      memory: null,
      specs: null,
      user: "Review PR #482",
    },
    tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
    raw_output: '{"verdict":"request_changes"}',
    memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
    specs_read: [],
    log: [
      { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
      { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
    ],
    ...overrides,
  });
}
