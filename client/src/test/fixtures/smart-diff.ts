/**
 * Test fixtures for the Smart Diff tab: the `GET /pulls/:id/smart-diff` body
 * (`SmartDiff`), one persisted finding (`FindingRecord`), one review row of
 * `GET /pulls/:id/reviews` (`ReviewRecord`) and one changed file (`PrFile`),
 * each parsed with its shared Zod contract.
 */
import { FindingRecord, PrFile, ReviewRecord, SmartDiff, SmartDiffFile } from "@devdigest/shared";
import type { SmartDiffRole } from "@devdigest/shared";

export function makeFinding(overrides: Partial<FindingRecord> = {}): FindingRecord {
  return FindingRecord.strict().parse({
    id: "f1",
    severity: "CRITICAL",
    category: "security",
    title: "Hardcoded Stripe secret key",
    file: "src/config.ts",
    start_line: 11,
    end_line: 11,
    rationale: "A live key is committed in source.",
    suggestion: "Move the key to an environment variable.",
    confidence: 0.95,
    kind: "finding",
    trifecta_components: null,
    evidence: null,
    review_id: "r1",
    accepted_at: null,
    dismissed_at: null,
    ...overrides,
  });
}

export function makeReview(overrides: Partial<ReviewRecord> = {}): ReviewRecord {
  return ReviewRecord.strict().parse({
    id: "r1",
    pr_id: "pr-1",
    agent_id: "a1",
    run_id: null,
    agent_name: "Security",
    kind: "review",
    verdict: "request_changes",
    summary: "One blocker.",
    score: 60,
    model: "gpt-4.1",
    grounding: null,
    created_at: "2026-11-28T10:00:00.000Z",
    findings: [],
    ...overrides,
  });
}

export function makePrFile(overrides: Partial<PrFile> = {}): PrFile {
  return PrFile.strict().parse({
    path: "src/config.ts",
    additions: 2,
    deletions: 0,
    patch: null,
    ...overrides,
  });
}

/** One file of a Smart Diff group; `finding_lines` is empty unless given. */
export function makeSmartFile(path: string, finding_lines: number[] = []): SmartDiffFile {
  return SmartDiffFile.strict().parse({ path, additions: 2, deletions: 0, finding_lines });
}

/** A response with the five groups in display order, all empty unless `files` fills a role. */
export function makeSmartDiff(
  files: Partial<Record<SmartDiffRole, SmartDiffFile[]>> = {},
  overrides: Partial<SmartDiff> = {},
): SmartDiff {
  const roles: SmartDiffRole[] = ["core", "tests", "wiring", "docs", "boilerplate"];
  return SmartDiff.strict().parse({
    groups: roles.map((role) => ({ role, files: files[role] ?? [] })),
    split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
    ...overrides,
  });
}
