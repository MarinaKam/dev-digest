import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, waitFor, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Repo } from "@devdigest/shared";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import { reposRefetchInterval, useRepoAccess } from "./repos";

describe("reposRefetchInterval", () => {
  const repo = (clone_status: string) => ({ clone_status });

  it.each([["pending"], ["cloning"]])("polls while a clone is %s", (status) => {
    expect(reposRefetchInterval([repo("ready"), repo(status)])).toBe(3_000);
  });

  it.each([[undefined], [[]], [[repo("ready"), repo("failed"), repo("none")]]])(
    "does not poll when no clone is in flight (%j)",
    (repos) => {
      expect(reposRefetchInterval(repos)).toBe(false);
    },
  );
});

const REPO: Repo = {
  id: "repo-1",
  workspace_id: "ws-1",
  owner: "acme",
  name: "private",
  full_name: "acme/private",
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
  clone_status: "failed",
  access_problem: { code: "no_access", source: "clone", at: "2026-11-28T10:00:00.000Z" },
};

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return React.createElement(QueryClientProvider, { client: qc }, children);
}

describe("useRepoAccess", () => {
  beforeEach(() => {
    apiMock.get.mockImplementation(async (path: string) => (path === "/repos" ? [REPO] : []));
    apiMock.post.mockResolvedValue({ status: "refreshing" });
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("reports the repo's problem, and Retry re-enqueues the clone and reads the repos again", async () => {
    const { result } = renderHook(() => useRepoAccess("repo-1"), { wrapper });

    await waitFor(() => expect(result.current.problem?.code).toBe("no_access"));
    const reposReads = apiMock.get.mock.calls.filter(([path]) => path === "/repos").length;

    act(() => result.current.retry());

    await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith("/repos/repo-1/refresh"));
    await waitFor(() =>
      expect(apiMock.get.mock.calls.filter(([path]) => path === "/repos").length).toBeGreaterThan(
        reposReads,
      ),
    );
  });

  it("reads the repos again after the PR list was read, which records the sync outcome", async () => {
    renderHook(() => useRepoAccess("repo-1"), { wrapper });

    await waitFor(() => expect(apiMock.get).toHaveBeenCalledWith("/repos/repo-1/pulls"));
    await waitFor(() =>
      expect(apiMock.get.mock.calls.filter(([path]) => path === "/repos").length).toBeGreaterThan(1),
    );
  });

  it("has no problem for a repo that is fine", async () => {
    apiMock.get.mockImplementation(async (path: string) =>
      path === "/repos" ? [{ ...REPO, clone_status: "ready", access_problem: null }] : [],
    );
    const { result } = renderHook(() => useRepoAccess("repo-1"), { wrapper });

    await waitFor(() => expect(result.current.cloneStatus).toBe("ready"));
    expect(result.current.problem).toBeNull();
    expect(result.current.retrying).toBe(false);
  });
});
