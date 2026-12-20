/**
 * Test fixtures for the Eval Pipeline DTOs, each parsed with its shared Zod
 * contract (a field the API does not send throws when the fixture is built).
 */
import {
  EvalCase,
  EvalCaseDraft,
  EvalCaseList,
  EvalCaseTrial,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
  EvalTrialResult,
} from "@devdigest/shared";

export const EVAL_AGENT_ID = "6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b";
export const EVAL_RUN_ID = "2c7e9a10-5d3b-4f6a-8b1e-3a9c0d4e5f60";
export const EVAL_CASE_ID = "9d8c7b6a-1e2f-4a3b-9c4d-5e6f7a8b9c0d";

const EXPECTATION = {
  type: "must_find",
  file: "src/auth.ts",
  start_line: 10,
  end_line: 14,
  severity: "CRITICAL",
  category: "security",
  title: "SQL injection",
};
const INPUT_META = { title: "Add login", body: "", head_sha: null };

export function makeEvalCase(overrides: Partial<EvalCase> = {}): EvalCase {
  return EvalCase.strict().parse({
    id: EVAL_CASE_ID,
    owner_kind: "agent",
    owner_id: EVAL_AGENT_ID,
    name: "SQL injection in login",
    input_diff: "diff --git a/src/auth.ts b/src/auth.ts\n+query(`select ${id}`)\n",
    input_meta: INPUT_META,
    expectation: EXPECTATION,
    source_finding_id: null,
    notes: null,
    last_outcome: null,
    ...overrides,
  });
}

export function makeEvalCaseList(overrides: Partial<EvalCaseList> = {}): EvalCaseList {
  return EvalCaseList.strict().parse({ dataset_version: 1, cases: [makeEvalCase()], ...overrides });
}

export function makeEvalCaseDraft(overrides: Partial<EvalCaseDraft> = {}): EvalCaseDraft {
  const { id: _id, owner_kind: _k, owner_id: _o, last_outcome: _l, ...input } = makeEvalCase();
  return EvalCaseDraft.strict().parse({
    agent_id: EVAL_AGENT_ID,
    agent_name: "Security",
    case: input,
    ...overrides,
  });
}

export function makeEvalRun(overrides: Partial<EvalRunSummary> = {}): EvalRunSummary {
  return EvalRunSummary.strict().parse({
    id: EVAL_RUN_ID,
    agent_id: EVAL_AGENT_ID,
    agent_name: "Security",
    agent_version: 1,
    provider: "openai",
    model: "gpt-4.1",
    dataset_version: 1,
    trials: 1,
    status: "done",
    error: null,
    started_at: "2026-12-10T10:00:00.000Z",
    duration_ms: 42000,
    trials_finished: 1,
    trials_total: 1,
    recall: 0.8,
    precision: 0.75,
    grounding_pass_rate: 1,
    findings_kept: 4,
    invalid_citations: 0,
    cases_passed: 1,
    cases_total: 1,
    tokens_in: 12000,
    tokens_out: 1500,
    cost_usd: 0.0123,
    cost_complete: true,
    ...overrides,
  });
}

export function makeEvalTrialResult(overrides: Partial<EvalTrialResult> = {}): EvalTrialResult {
  return EvalTrialResult.strict().parse({
    case_id: EVAL_CASE_ID,
    trial: 1,
    status: "answered",
    error: null,
    pass: true,
    kept: [],
    dropped: [],
    duration_ms: 8000,
    tokens_in: 12000,
    tokens_out: 1500,
    cost_usd: 0.0123,
    ...overrides,
  });
}

export const EVAL_TRIAL_ID = "4b1d2c3e-6f7a-4e8b-9c0d-1a2b3c4d5e6f";

export function makeEvalCaseTrial(overrides: Partial<EvalCaseTrial> = {}): EvalCaseTrial {
  return EvalCaseTrial.strict().parse({
    id: EVAL_TRIAL_ID,
    agent_id: EVAL_AGENT_ID,
    model: "gpt-4.1",
    status: "finished",
    result: makeEvalTrialResult(),
    ...overrides,
  });
}

export function makeEvalRunDetail(overrides: Partial<EvalRunDetail> = {}): EvalRunDetail {
  const { id, name, input_diff, input_meta, expectation } = makeEvalCase();
  return EvalRunDetail.strict().parse({
    ...makeEvalRun(),
    config: { system_prompt: "You are a reviewer.", strategy: "single-pass", skills: [] },
    cases: [{ id, name, input_diff, input_meta, expectation }],
    results: [makeEvalTrialResult()],
    ...overrides,
  });
}

export function makeEvalDashboard(overrides: Partial<EvalDashboard> = {}): EvalDashboard {
  const run = makeEvalRun();
  return EvalDashboard.strict().parse({
    agents: [{ id: EVAL_AGENT_ID, name: "Security", model: "gpt-4.1", latest_run: run }],
    recent_runs: [run],
    ...overrides,
  });
}
