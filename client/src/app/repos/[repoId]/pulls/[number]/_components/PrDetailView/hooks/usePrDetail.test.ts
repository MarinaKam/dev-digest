import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const m = vi.hoisted(() => ({
  params: {} as Record<string, string>,
  set: vi.fn(),
  detailCalls: [] as (string | null)[],
  pullsLoading: false,
  detailLoading: false,
  detail: undefined as unknown,
  reviews: undefined as unknown,
}));

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "r1", number: "7" }) }));
vi.mock("@/lib/query-params", () => ({
  useQueryParams: () => ({ get: (k: string) => m.params[k] ?? null, set: m.set }),
}));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: { full_name: "acme/api" } }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks/pulls", () => ({
  usePulls: () => ({ data: [{ id: "pr-uuid", number: 7 }], isLoading: m.pullsLoading }),
  usePullDetail: (id: string | null) => {
    m.detailCalls.push(id);
    return { data: m.detail, isLoading: m.detailLoading, isError: false, error: null, refetch: vi.fn() };
  },
}));
vi.mock("@/lib/hooks/reviews", () => ({
  usePrReviews: () => ({ data: m.reviews }),
  useLiveRuns: () => ({ liveRunIds: ["run-2"], refresh: vi.fn() }),
}));

import { usePrDetail } from "./usePrDetail";

beforeEach(() => {
  Object.assign(m, { params: {}, detailCalls: [], pullsLoading: false, detailLoading: false, detail: { number: 7 }, reviews: undefined });
  m.set.mockClear();
});

describe("usePrDetail", () => {
  it("resolves the PR number of the route to the row's uuid before loading the detail", () => {
    const { result } = renderHook(() => usePrDetail());
    expect(m.detailCalls.at(-1)).toBe("pr-uuid");
    expect(result.current.prId).toBe("pr-uuid");
    expect(result.current.repoFullName).toBe("acme/api");
  });

  it("opens the overview tab when the URL names none, and keeps the tab in the URL", () => {
    const { result } = renderHook(() => usePrDetail());
    expect(result.current.tab).toBe("overview");
    result.current.setTab("diff");
    expect(m.set).toHaveBeenCalledWith("tab", "diff");
  });

  it("counts the findings of every review and finds the traced one", () => {
    m.params = { trace: "run-2" };
    m.reviews = [
      { run_id: "run-1", findings: [{}, {}] },
      { run_id: "run-2", findings: [{}], agent_name: "General" },
    ];
    const { result } = renderHook(() => usePrDetail());
    expect(result.current.findingsCount).toBe(3);
    expect(result.current.tracedReview?.agent_name).toBe("General");
    result.current.closeTrace();
    expect(m.set).toHaveBeenCalledWith("trace", null);
  });

  it("is loading while the pulls list or the detail loads", () => {
    m.detailLoading = true;
    expect(renderHook(() => usePrDetail()).result.current.loading).toBe(true);
    m.detailLoading = false;
    m.pullsLoading = true;
    expect(renderHook(() => usePrDetail()).result.current.loading).toBe(true);
  });
});
