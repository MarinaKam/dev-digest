import { createElement, type ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { makeEvalCaseList, makeEvalCaseTrial, makeEvalRun } from "@/test/fixtures/evals";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), del: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import {
  EVAL_POLL_MS,
  evalKeys,
  evalRunsPollInterval,
  runsJustEnded,
  useCreateEvalCase,
  useEvalCaseTrial,
  useStartEvalCaseTrial,
  useEvalCases,
  useEvalRuns,
  useStartEvalRun,
} from "./evals";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { qc, wrapper };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("poll rule", () => {
  it("polls only while a run is running", () => {
    expect(evalRunsPollInterval(undefined)).toBe(false);
    expect(evalRunsPollInterval([])).toBe(false);
    expect(evalRunsPollInterval([makeEvalRun()])).toBe(false);
    expect(evalRunsPollInterval([makeEvalRun(), makeEvalRun({ status: "running" })])).toBe(EVAL_POLL_MS);
  });

  it("flags the end of the last running run", () => {
    expect(runsJustEnded(true, [makeEvalRun()])).toBe(true);
    expect(runsJustEnded(true, [makeEvalRun({ status: "running" })])).toBe(false);
    expect(runsJustEnded(false, [makeEvalRun()])).toBe(false);
    expect(runsJustEnded(true, undefined)).toBe(false);
  });
});

describe("useEvalCases", () => {
  it("sends one GET and no write", async () => {
    apiMock.get.mockResolvedValue(makeEvalCaseList());
    const { wrapper } = setup();
    const { result } = renderHook(() => useEvalCases("a1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(apiMock.get).toHaveBeenCalledWith("/agents/a1/eval-cases");
    expect(apiMock.post).not.toHaveBeenCalled();
  });
});

describe("useEvalRuns", () => {
  it("polls a run found running on mount until it is done, then stops", async () => {
    vi.useFakeTimers();
    try {
      const progress = (trials_finished: number, status: "running" | "done" = "running") => [
        makeEvalRun({ status, trials_finished, trials_total: 30 }),
      ];
      const replies = [progress(4), progress(12), progress(20), progress(30, "done")];
      apiMock.get.mockImplementation(() => Promise.resolve(replies[Math.min(apiMock.get.mock.calls.length - 1, 3)]));
      const { wrapper } = setup();
      const { result } = renderHook(() => useEvalRuns("a1"), { wrapper });
      const finished = () => result.current.data?.[0]?.trials_finished;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(finished()).toBe(4);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(EVAL_POLL_MS + 10);
      });
      expect(finished()).toBe(12);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(EVAL_POLL_MS + 10);
      });
      expect(finished()).toBe(20);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(EVAL_POLL_MS + 10);
      });
      expect(result.current.data?.[0]?.status).toBe("done");
      expect(finished()).toBe(30);
      const calls = apiMock.get.mock.calls.filter(([path]) => path === "/agents/a1/eval-runs").length;
      await act(async () => {
        await vi.advanceTimersByTimeAsync(EVAL_POLL_MS * 5);
      });
      expect(apiMock.get.mock.calls.filter(([path]) => path === "/agents/a1/eval-runs")).toHaveLength(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refetches cases, runs and dashboard once when the last running run ends", async () => {
    const running = [makeEvalRun({ status: "running" })];
    const ended = [makeEvalRun()];
    let server = running;
    apiMock.get.mockImplementation(() => Promise.resolve(server));
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useEvalRuns("a1"), { wrapper });
    await waitFor(() => expect(result.current.data).toEqual(running));
    expect(spy).not.toHaveBeenCalled();
    server = ended;
    qc.setQueryData(evalKeys.runs("a1"), ended);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(4));
    qc.setQueryData(evalKeys.runs("a1"), [...ended]);
    await waitFor(() => expect(result.current.data).toEqual(ended));
    expect(spy).toHaveBeenCalledTimes(4);
  });
});

describe("case mutations", () => {
  it("invalidate cases and dashboard, and a failed call keeps the global toast off", async () => {
    apiMock.post.mockImplementation(() => Promise.reject(new Error("name taken")));
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useCreateEvalCase("a1"), { wrapper });
    result.current.mutate(makeEvalCaseList().cases[0] as never);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(spy).not.toHaveBeenCalled();
    expect(qc.getMutationCache().getAll()[0]?.meta).toEqual({ toastErrors: false });
    apiMock.post.mockResolvedValue({});
    result.current.mutate(makeEvalCaseList().cases[0] as never);
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
  });
});

describe("useStartEvalRun", () => {
  it("keeps the global toast off, the dialog words the error", async () => {
    apiMock.post.mockImplementation(() => Promise.reject(new Error("busy")));
    const { qc, wrapper } = setup();
    const { result } = renderHook(() => useStartEvalRun("a1"), { wrapper });
    result.current.mutate({ trials: 1 });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(qc.getMutationCache().getAll()[0]?.meta).toEqual({ toastErrors: false });
  });
});

describe("test run of one case", () => {
  const running = makeEvalCaseTrial({ status: "running", result: null });
  const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const gets = () => apiMock.get.mock.calls.filter(([p]) => p === `/eval/case-trials/${running.id}`).length;

  it("posts the case to the agent, keeps the global toast off and invalidates nothing", async () => {
    apiMock.post.mockResolvedValue(running);
    const { qc, wrapper } = setup();
    const spy = vi.spyOn(qc, "invalidateQueries");
    const { result } = renderHook(() => useStartEvalCaseTrial("a1"), { wrapper });
    const input = makeEvalCaseList().cases[0] as never;
    await act(async () => void (await result.current.mutateAsync(input)));
    expect(apiMock.post).toHaveBeenCalledWith("/agents/a1/eval-case-trials", input);
    expect(qc.getMutationCache().getAll()[0]?.meta).toEqual({ toastErrors: false });
    expect(spy).not.toHaveBeenCalled();
  });

  it("does not read anything without an id", () => {
    const { wrapper } = setup();
    renderHook(() => useEvalCaseTrial(null), { wrapper });
    expect(apiMock.get).not.toHaveBeenCalled();
  });

  it("polls while running and stops once finished", async () => {
    vi.useFakeTimers();
    try {
      apiMock.get.mockResolvedValueOnce(running).mockResolvedValue(makeEvalCaseTrial());
      const { wrapper } = setup();
      const { result } = renderHook(() => useEvalCaseTrial(running.id), { wrapper });
      await tick(0);
      expect(result.current.data?.status).toBe("running");
      await tick(EVAL_POLL_MS + 10);
      expect(result.current.data?.status).toBe("finished");
      const calls = gets();
      await tick(EVAL_POLL_MS * 5);
      expect(gets()).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the test run after one failed read", async () => {
    vi.useFakeTimers();
    try {
      apiMock.get
        .mockResolvedValueOnce(running)
        .mockRejectedValueOnce(new TypeError("network"))
        .mockResolvedValue(makeEvalCaseTrial());
      const { wrapper } = setup();
      const { result } = renderHook(() => useEvalCaseTrial(running.id), { wrapper });
      await tick(0);
      // Reading `data` makes the query re-render the hook when it changes.
      expect(result.current.data?.status).toBe("running");
      await tick(EVAL_POLL_MS + 10);
      expect(result.current.isError).toBe(false);
      await tick(EVAL_POLL_MS);
      expect(result.current.data?.status).toBe("finished");
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops polling on an error and does not retry a 404", async () => {
    vi.useFakeTimers();
    try {
      apiMock.get.mockResolvedValueOnce(running).mockRejectedValue(new ApiError("gone", 404));
      const { wrapper } = setup();
      const { result } = renderHook(() => useEvalCaseTrial(running.id), { wrapper });
      await tick(EVAL_POLL_MS + 10);
      expect(result.current.isError).toBe(true);
      const calls = gets();
      await tick(EVAL_POLL_MS * 5);
      expect(gets()).toBe(calls);
    } finally {
      vi.useRealTimers();
    }
  });
});
