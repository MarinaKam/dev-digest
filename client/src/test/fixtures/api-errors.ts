/**
 * Test fixtures for API errors. The body is parsed with the shared
 * `ApiErrorBody` envelope and turned into an `ApiError` the way `apiFetch`
 * does, so a test sees exactly what a hook sees after a failed request.
 */
import { ApiErrorBody, type RepoAccessProblem } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { makeRepoAccessProblem } from "./repos";

/** The `ApiError` that `apiFetch` throws for an error response with this body. */
export function makeApiError(status: number, body: ApiErrorBody): ApiError {
  const { error } = ApiErrorBody.parse(body);
  return new ApiError(error.message, status, error.code, error.details);
}

/**
 * A PR-list read GitHub refused: 424 `repo_access_problem`, the problem in
 * `details` (server `RepoAccessError`, `modules/pulls/service.ts`).
 */
export function makeRepoAccessRefusal(problem: Partial<RepoAccessProblem> = {}): ApiError {
  return makeApiError(424, {
    error: {
      code: "repo_access_problem",
      message: "GitHub refuses this repository to the configured token.",
      details: makeRepoAccessProblem(problem),
    },
  });
}
