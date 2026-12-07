import { createElement, type ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { makeBriefView, makePrBrief } from "@/test/fixtures/brief";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import { pullKeys } from "./pulls";
import { reviewKeys } from "./reviews";
import { BRIEF_POLL_MS, briefKeys, briefPollInterval, useBrief, useGenerateBrief } from "./brief";

const PR_ID = "pr-1";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { qc, wrapper };
}

const generating = () => makeBriefView({ status: "generating" });

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("briefPollInterval", () => {
  it("briefPollInterval: 2000 while generating, false otherwise", () => {
    expect(BRIEF_POLL_MS).toBe(2000);
    expect(briefPollInterval(undefined)).toBe(false);
    expect(briefPollInterval(makeBriefView())).toBe(false);
    expect(briefPollInterval(makeBriefView({ status: "none", brief: null }))).toBe(false);
    expect(briefPollInterval(generating())).toBe(2000);
  });
});

describe("useBrief", () => {
  it("polls while generating, stops after", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiMock.get.mockResolvedValueOnce(generating()).mockResolvedValue(makeBriefView());
    const { wrapper } = setup();

    const { result } = renderHook(() => useBrief(PR_ID), { wrapper });
    await waitFor(() => expect(result.current.data?.status).toBe("generating"));
    expect(apiMock.get).toHaveBeenCalledWith(`/pulls/${PR_ID}/brief`);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRIEF_POLL_MS + 50);
    });
    await waitFor(() => expect(result.current.data?.status).toBe("ready"));
    expect(apiMock.get).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(BRIEF_POLL_MS * 3);
    });
    expect(apiMock.get).toHaveBeenCalledTimes(2);
  });

  it("does not retry a failed read and does not read without a PR id", async () => {
    apiMock.get.mockRejectedValue(new ApiError("nope", 404, "not_found"));
    const { wrapper } = setup();
    const { result } = renderHook(() => useBrief(PR_ID), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(apiMock.get).toHaveBeenCalledTimes(1);

    apiMock.get.mockClear();
    renderHook(() => useBrief(null), { wrapper });
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

describe("useGenerateBrief", () => {
  it("sets generating at once keeping the brief, then writes the returned view", async () => {
    const before = makeBriefView({ stale: true });
    const after = makeBriefView({ brief: makePrBrief({ summary: "New." }) });
    let release: (v: unknown) => void = () => undefined;
    apiMock.post.mockReturnValue(new Promise((r) => (release = r)));
    const { qc, wrapper } = setup();
    qc.setQueryData(briefKeys.view(PR_ID), before);

    const { result } = renderHook(() => useGenerateBrief(PR_ID), { wrapper });
    act(() => {
      result.current.mutate();
    });
    await waitFor(() =>
      expect(qc.getQueryData<typeof before>(briefKeys.view(PR_ID))?.status).toBe("generating"),
    );
    const mid = qc.getQueryData<typeof before>(briefKeys.view(PR_ID));
    expect(mid?.brief).toEqual(before.brief);
    expect(mid?.stale).toBe(true);
    expect(apiMock.post).toHaveBeenCalledWith(`/pulls/${PR_ID}/brief`);

    await act(async () => {
      release(after);
    });
    await waitFor(() => expect(qc.getQueryData(briefKeys.view(PR_ID))).toEqual(after));
  });

  it("invalidates the view on error so last_error is read", async () => {
    apiMock.post.mockRejectedValue(new ApiError("down", 503, "llm_unavailable"));
    const { qc, wrapper } = setup();
    qc.setQueryData(briefKeys.view(PR_ID), makeBriefView());

    const { result } = renderHook(() => useGenerateBrief(PR_ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });

    expect(qc.getQueryState(briefKeys.view(PR_ID))?.isInvalidated).toBe(true);
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError));
  });

  it("invalidates the PR detail and smart-diff queries on success", async () => {
    apiMock.post.mockResolvedValue(makeBriefView());
    const { qc, wrapper } = setup();
    qc.setQueryData(pullKeys.detail(PR_ID), { files: [] });
    qc.setQueryData(reviewKeys.smartDiff(PR_ID), { groups: [] });

    const { result } = renderHook(() => useGenerateBrief(PR_ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync();
    });

    expect(qc.getQueryState(pullKeys.detail(PR_ID))?.isInvalidated).toBe(true);
    expect(qc.getQueryState(reviewKeys.smartDiff(PR_ID))?.isInvalidated).toBe(true);
  });

  it("does not invalidate the PR detail and smart-diff queries on error", async () => {
    apiMock.post.mockRejectedValue(new ApiError("slow down", 429));
    const { qc, wrapper } = setup();
    qc.setQueryData(pullKeys.detail(PR_ID), { files: [] });
    qc.setQueryData(reviewKeys.smartDiff(PR_ID), { groups: [] });

    const { result } = renderHook(() => useGenerateBrief(PR_ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });

    expect(qc.getQueryState(pullKeys.detail(PR_ID))?.isInvalidated).toBe(false);
    expect(qc.getQueryState(reviewKeys.smartDiff(PR_ID))?.isInvalidated).toBe(false);
  });

  it("exposes the 429 and the network error of the request as mutation.error, cleared by the next attempt", async () => {
    apiMock.post.mockRejectedValueOnce(new ApiError("slow down", 429));
    const { qc, wrapper } = setup();
    qc.setQueryData(briefKeys.view(PR_ID), makeBriefView());
    const { result } = renderHook(() => useGenerateBrief(PR_ID), { wrapper });
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });
    await waitFor(() => expect((result.current.error as ApiError).status).toBe(429));

    apiMock.post.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    await act(async () => {
      await result.current.mutateAsync().catch(() => undefined);
    });
    await waitFor(() => expect(result.current.error).toBeInstanceOf(TypeError));

    apiMock.post.mockResolvedValueOnce(makeBriefView());
    await act(async () => {
      await result.current.mutateAsync();
    });
    await waitFor(() => expect(result.current.error).toBeNull());
  });
});
