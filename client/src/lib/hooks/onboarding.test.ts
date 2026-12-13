import { createElement, type ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { makeGeneratingView, makeOnboardingView } from "@/test/fixtures/onboarding";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import {
  ONBOARDING_POLL_MS,
  isOnboardingRunning,
  onboardingKeys,
  onboardingPollInterval,
  useGenerateOnboarding,
  useOnboarding,
} from "./onboarding";

const REPO_ID = "repo-1";

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client: qc }, children);
  return { qc, wrapper };
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("onboardingPollInterval", () => {
  it("polls only while generating", () => {
    expect(onboardingPollInterval(undefined)).toBe(false);
    expect(onboardingPollInterval(makeOnboardingView())).toBe(false);
    expect(onboardingPollInterval(makeGeneratingView())).toBe(ONBOARDING_POLL_MS);
  });
});

describe("useOnboarding", () => {
  it("polls while generating, stops after", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    apiMock.get
      .mockResolvedValueOnce(makeGeneratingView())
      .mockResolvedValue(makeOnboardingView());
    const { wrapper } = setup();

    const { result } = renderHook(() => useOnboarding(REPO_ID), { wrapper });
    await waitFor(() => expect(result.current.data?.state).toBe("generating"));
    expect(apiMock.get).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONBOARDING_POLL_MS + 50);
    });
    await waitFor(() => expect(result.current.data?.state).toBe("ready"));
    expect(apiMock.get).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(ONBOARDING_POLL_MS * 3);
    });
    expect(apiMock.get).toHaveBeenCalledTimes(2);
  });

  it("does not read without a repo id", () => {
    const { wrapper } = setup();
    renderHook(() => useOnboarding(null), { wrapper });
    expect(apiMock.get).not.toHaveBeenCalled();
  });
});

describe("useGenerateOnboarding", () => {
  it("sets generating in the cache at once, keeping the stored tour", async () => {
    apiMock.post.mockResolvedValue({ state: "generating" });
    const { qc, wrapper } = setup();
    const before = makeOnboardingView({ stale: true });
    qc.setQueryData(onboardingKeys.view(REPO_ID), before);

    const { result } = renderHook(() => useGenerateOnboarding(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(REPO_ID);
    });

    expect(apiMock.post).toHaveBeenCalledWith(`/repos/${REPO_ID}/onboarding/generate`);
    const view = qc.getQueryData<typeof before>(onboardingKeys.view(REPO_ID));
    expect(view?.state).toBe("generating");
    expect(view?.tour).toEqual(before.tour);
    expect(view?.stale).toBe(true);
  });

  it("refetches on a 409 instead of toasting", async () => {
    apiMock.post.mockRejectedValue(new ApiError("busy", 409, "onboarding_running"));
    const { qc, wrapper } = setup();
    qc.setQueryData(onboardingKeys.view(REPO_ID), makeOnboardingView());

    const { result } = renderHook(() => useGenerateOnboarding(), { wrapper });
    await act(async () => {
      await result.current.mutateAsync(REPO_ID).catch(() => undefined);
    });

    expect(qc.getQueryState(onboardingKeys.view(REPO_ID))?.isInvalidated).toBe(true);
    await waitFor(() => expect(result.current.error).toBeInstanceOf(ApiError));
  });
});

describe("isOnboardingRunning", () => {
  it("recognises only the onboarding_running refusal", () => {
    expect(isOnboardingRunning(new ApiError("busy", 409, "onboarding_running"))).toBe(true);
    expect(isOnboardingRunning(new ApiError("no index", 409, "onboarding_unavailable"))).toBe(false);
    expect(isOnboardingRunning(new Error("x"))).toBe(false);
  });
});
