/**
 * Test fixture for one row of `GET /repos/:id/pulls`, shaped as the server's
 * `toPrListItem` sends it, and parsed with the shared `PrMeta` contract.
 */
import { PrMeta } from "@devdigest/shared";

export function makePull(overrides: Partial<PrMeta> = {}): PrMeta {
  return PrMeta.strict().parse({
    id: "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d",
    number: 455,
    title: "Webhook retry with exponential backoff",
    author: "tomek.w",
    branch: "feat/retry",
    base: "main",
    head_sha: "4f1c2d3e5a6b7c8d9e0f1a2b3c4d5e6f7a8b9c0d",
    additions: 20,
    deletions: 4,
    files_count: 2,
    status: "needs_review",
    opened_at: "2026-10-30T14:00:00.000Z",
    updated_at: "2026-11-01T09:00:00.000Z",
    score: null,
    cost_usd: null,
    active_runs: 0,
    findings_by_severity: null,
    ...overrides,
  });
}
