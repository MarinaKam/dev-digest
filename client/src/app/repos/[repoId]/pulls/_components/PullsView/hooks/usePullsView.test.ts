import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, cleanup, act } from "@testing-library/react";
import type { PrMeta, Repo, RepoAccessProblem } from "@devdigest/shared";
import { ApiError } from "@/lib/api";

const REPO_ID = "repo-1";

const state = vi.hoisted(() => ({
  pulls: undefined as PrMeta[] | undefined,
  isLoading: false,
  error: null as unknown,
  repoProblem: null as RepoAccessProblem | null,
  cloneStatus: "failed" as Repo["clone_status"],
  refreshPending: false,
}));
const refetch = vi.hoisted(() => vi.fn());
const refreshMutate = vi.hoisted(() => vi.fn());
const setParam = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-1" }) }));
vi.mock("@/lib/query-params", () => ({
  useQueryParams: () => ({ get: (key: string) => (key === "status" ? "all" : null), set: setParam }),
}));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/lib/hooks/pulls", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/pulls")>()),
  usePulls: () => ({ data: state.pulls, isLoading: state.isLoading, error: state.error, refetch }),
}));
vi.mock("@/lib/hooks/repos", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/repos")>()),
  useRepos: () => ({
    data: [
      {
        id: "repo-1",
        full_name: "acme/axiom-lab",
        clone_status: state.cloneStatus,
        access_problem: state.repoProblem,
      },
    ],
  }),
  useRefreshRepo: () => ({ mutate: refreshMutate, isPending: state.refreshPending }),
}));

import { usePullsView } from "./usePullsView";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  Object.assign(state, {
    pulls: undefined,
    isLoading: false,
    error: null,
    repoProblem: null,
    cloneStatus: "failed",
    refreshPending: false,
  });
});

function pr(number: number, status: PrMeta["status"], title = `PR ${number}`): PrMeta {
  return {
    id: `pr-${number}`,
    number,
    title,
    author: "a",
    branch: "b",
    base: "main",
    head_sha: "sha",
    additions: 1,
    deletions: 1,
    files_count: 1,
    status,
    updated_at: `2026-11-0${number}T09:00:00.000Z`,
    score: null,
  };
}

const PR_SYNC: RepoAccessProblem = { code: "not_found", source: "pr_sync", at: "2026-11-28T10:00:00.000Z" };
const CLONE: RepoAccessProblem = { code: "no_access", source: "clone", at: "2026-11-28T09:00:00.000Z" };
const refused = (problem: RepoAccessProblem) =>
  new ApiError("refused", 424, "repo_access_problem", problem);

describe("usePullsView", () => {
  it("is loading until the first PR-list read answers", () => {
    state.isLoading = true;
    const { result } = renderHook(() => usePullsView());
    expect(result.current.state).toEqual({ kind: "loading" });
  });

  it("lists the filtered, newest-first PRs with their counts when the read works", () => {
    state.pulls = [pr(1, "needs_review"), pr(2, "merged"), pr(3, "reviewed")];
    const { result } = renderHook(() => usePullsView());

    const view = result.current.state;
    expect(view.kind).toBe("list");
    if (view.kind !== "list") return;
    expect(view.pulls.map((p) => p.number)).toEqual([3, 2, 1]);
    expect(view).toMatchObject({ openCount: 2, needsReviewCount: 1, problem: null });
    expect(result.current.repoFullName).toBe("acme/axiom-lab");
  });

  it("is unreachable when the PR-list read is refused, whatever data the cache still holds", () => {
    state.pulls = [pr(1, "needs_review")];
    state.error = refused(PR_SYNC);
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "unreachable", problem: PR_SYNC });
  });

  it("ignores a pr_sync problem on the repo: only the PR-list response decides", () => {
    state.pulls = [pr(1, "needs_review")];
    state.repoProblem = PR_SYNC;
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "list", problem: null });
  });

  it("words a refused read with the repo's clone problem, the more specific one", () => {
    state.error = refused(PR_SYNC);
    state.repoProblem = CLONE;
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "unreachable", problem: CLONE });
  });

  it("keeps a working list and shows a clone problem above it", () => {
    state.pulls = [pr(1, "needs_review")];
    state.repoProblem = CLONE;
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "list", problem: CLONE });
  });

  it("is an error for any other failed read", () => {
    const boom = new ApiError("down", 500);
    state.error = boom;
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "error", error: boom });
  });

  it("Retry re-enqueues the clone and then reads the PR list again", () => {
    state.error = refused(PR_SYNC);
    const { result } = renderHook(() => usePullsView());
    const view = result.current.state;
    if (view.kind !== "unreachable") throw new Error(`expected unreachable, got ${view.kind}`);

    act(() => view.retry());

    expect(refreshMutate).toHaveBeenCalledWith(REPO_ID, expect.objectContaining({ onSuccess: expect.any(Function) }));
    refreshMutate.mock.calls[0]?.[1]?.onSuccess();
    expect(refetch).toHaveBeenCalledTimes(1);
  });

  it("is retrying while a clone is in flight", () => {
    state.error = refused(PR_SYNC);
    state.cloneStatus = "cloning";
    const { result } = renderHook(() => usePullsView());

    expect(result.current.state).toMatchObject({ kind: "unreachable", retrying: true });
  });

  it("writes the status filter and the sort to the URL", () => {
    state.pulls = [];
    const { result } = renderHook(() => usePullsView());

    act(() => result.current.filters.onStatus("merged"));
    act(() => result.current.filters.onSort("oldest"));

    expect(setParam).toHaveBeenCalledWith("status", "merged");
    expect(setParam).toHaveBeenCalledWith("sort", "oldest");
  });
});
