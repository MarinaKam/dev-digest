import type { ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { RepoAccessProblem } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { makeRepoAccessRefusal } from "@/test/fixtures/api-errors";
import { makePull } from "@/test/fixtures/pulls";
import { makeRepo, makeRepoAccessProblem } from "@/test/fixtures/repos";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import { pullsAccessProblem, pullsRefetchInterval, retryPullsRead, usePulls } from "./pulls";
import { repoKeys } from "./repos";

describe("pullsRefetchInterval", () => {
  const row = (active_runs?: number | null) => makePull({ active_runs });

  it("polls fast while any PR has a review running", () => {
    expect(pullsRefetchInterval([row(0), row(2)])).toBe(4_000);
  });

  it.each([[undefined], [[]], [[row(0), row(null), row(undefined)]]])(
    "polls slowly when nothing is running (%j)",
    (rows) => {
      expect(pullsRefetchInterval(rows)).toBe(60_000);
    },
  );
});

describe("pullsAccessProblem", () => {
  const problem = makeRepoAccessProblem();

  it("reads the access problem of a refused PR-list read", () => {
    expect(pullsAccessProblem(makeRepoAccessRefusal(problem))).toEqual(problem);
  });

  it.each([
    ["another error code", new ApiError("x", 424, "conflict", problem)],
    ["a malformed payload", new ApiError("x", 424, "repo_access_problem", { code: "nope" })],
    ["no payload", new ApiError("x", 424, "repo_access_problem")],
    ["a plain error", new Error("boom")],
    ["no error", null],
  ])("is null for %s", (_label, err) => {
    expect(pullsAccessProblem(err)).toBeNull();
  });
});

describe("retryPullsRead", () => {
  it("never retries a read GitHub refused, since it would refuse again", () => {
    expect(retryPullsRead(0, makeRepoAccessRefusal({ code: "auth_failed" }))).toBe(false);
  });

  it("retries any other failure once", () => {
    const err = new ApiError("down", 500);
    expect(retryPullsRead(0, err)).toBe(true);
    expect(retryPullsRead(1, err)).toBe(false);
  });
});

describe("usePulls and the repos cache", () => {
  const REPO_ID = "repo-1";
  const refused = makeRepoAccessProblem({ code: "not_found" });
  const repo = (access_problem: RepoAccessProblem | null) =>
    makeRepo({ id: REPO_ID, full_name: "acme/private", access_problem });

  function setup(cachedRepos: unknown[]) {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    qc.setQueryData(repoKeys.all, cachedRepos);
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    return { qc, wrapper };
  }

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("a refused read puts its problem on the repo in the cache, and is not retried", async () => {
    apiMock.get.mockRejectedValue(makeRepoAccessRefusal(refused));
    const { qc, wrapper } = setup([repo(null)]);

    const { result } = renderHook(() => usePulls(REPO_ID), { wrapper });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(apiMock.get).toHaveBeenCalledTimes(1);
    expect(qc.getQueryData<{ access_problem: unknown }[]>(repoKeys.all)?.[0]?.access_problem).toEqual(
      refused,
    );
  });

  it("a working read after a problem re-reads the repos, which may have changed on the server", async () => {
    apiMock.get.mockImplementation(async (path: string) =>
      path === "/repos" ? [repo(null)] : [],
    );
    const { qc, wrapper } = setup([repo(refused)]);

    const { result } = renderHook(() => usePulls(REPO_ID), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(qc.getQueryState(repoKeys.all)?.isInvalidated).toBe(true);
  });

  it("a working read of a repo without a problem leaves the repos alone", async () => {
    apiMock.get.mockResolvedValue([]);
    const { qc, wrapper } = setup([repo(null)]);

    const { result } = renderHook(() => usePulls(REPO_ID), { wrapper });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(qc.getQueryState(repoKeys.all)?.isInvalidated).toBe(false);
  });
});
