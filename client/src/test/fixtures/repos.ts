/**
 * Test fixtures for the repo DTOs, shaped as `GET /repos` sends them
 * (server `toRepoDto`). Every factory parses its result with the shared Zod
 * contract, so a fixture that drifts from the API throws when it is built.
 * Only tests import this folder; `shared-imports.test.ts` enforces that.
 */
import { Repo, RepoAccessProblem } from "@devdigest/shared";

export const REPO_ID = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
export const WORKSPACE_ID = "3f2b8c1e-5d4a-4e6f-9b7c-2a1d0e9f8c7b";

export function makeRepoAccessProblem(overrides: Partial<RepoAccessProblem> = {}): RepoAccessProblem {
  return RepoAccessProblem.strict().parse({
    code: "no_access",
    source: "pr_sync",
    at: "2026-11-28T10:00:00.000Z",
    ...overrides,
  });
}

export function makeRepo(overrides: Partial<Repo> = {}): Repo {
  return Repo.strict().parse({
    id: REPO_ID,
    workspace_id: WORKSPACE_ID,
    owner: "acme",
    name: "axiom-lab",
    full_name: "acme/axiom-lab",
    default_branch: "main",
    clone_path: null,
    last_polled_at: "2026-11-28T09:55:00.000Z",
    created_by: null,
    clone_status: "ready",
    access_problem: null,
    ...overrides,
  });
}
