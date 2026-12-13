import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type { ConventionList } from "@devdigest/shared";
import { ERROR_RULE, ROUTE_RULE } from "../../test-utils";

const extractMutate = vi.hoisted(() => vi.fn());
const updateMutate = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({
  data: undefined as ConventionList | undefined,
  extractError: null as (Error & { code?: string }) | null,
  extracting: false,
  updating: undefined as { id: string } | undefined,
}));

vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({
    activeRepo: { id: "r1", name: "payments-api", full_name: "acme/payments-api", default_branch: "main" },
    reposLoaded: true,
  }),
}));
vi.mock("@/lib/hooks/conventions", () => ({
  isRunInFlight: (e: unknown) => (e as { code?: string } | null)?.code === "extraction_running",
  useConventions: () => ({ data: state.data, isLoading: false, error: null, refetch: vi.fn() }),
  useExtractConventions: () => ({ mutate: extractMutate, isPending: state.extracting, error: state.extractError }),
  useUpdateConvention: () => ({ mutate: updateMutate, isPending: state.updating != null, variables: state.updating }),
}));

import { useConventionsPage } from "./useConventionsPage";

const accepted = { ...ROUTE_RULE, accepted: true, status: "accepted" as const };
const rejected = { ...ERROR_RULE, id: "c3", status: "rejected" as const };

afterEach(() => {
  extractMutate.mockClear();
  updateMutate.mockClear();
  Object.assign(state, { data: undefined, extractError: null, extracting: false, updating: undefined });
});

describe("useConventionsPage", () => {
  it("counts accepted, pending and decidable candidates; a rejected one does not count", () => {
    state.data = { candidates: [accepted, ERROR_RULE, rejected], last_scan: null, running: null };
    const { result } = renderHook(() => useConventionsPage());
    expect(result.current.accepted.map((c) => c.id)).toEqual(["c1"]);
    expect(result.current.pendingCount).toBe(1);
    expect(result.current.decidableCount).toBe(2);
  });

  it("is scanning while a run is in flight on the server, and an 'already running' error is no failure", () => {
    const running = { started_at: "2026-11-28T12:00:00.000Z", sampling: "spread" as const, files_sampled: 3, model: "m" };
    state.data = { candidates: [], last_scan: null, running };
    state.extractError = Object.assign(new Error("busy"), { code: "extraction_running" });
    const { result } = renderHook(() => useConventionsPage());
    expect(result.current.scanning).toBe(true);
    expect(result.current.failure).toBeNull();
  });

  it("reports any other extraction error as a failure", () => {
    state.extractError = new Error("model down");
    const { result } = renderHook(() => useConventionsPage());
    expect(result.current.failure?.message).toBe("model down");
  });

  it("run clears the created notice and starts an extraction for the active repo", () => {
    const { result } = renderHook(() => useConventionsPage());
    act(() => result.current.setCreated({ id: "s1", name: "x" } as never));
    expect(result.current.created).not.toBeNull();
    act(() => result.current.run());
    expect(result.current.created).toBeNull();
    expect(extractMutate).toHaveBeenCalledWith({ repoId: "r1" });
  });

  it("setAll moves every candidate of one status to another", () => {
    state.data = { candidates: [ROUTE_RULE, ERROR_RULE, accepted], last_scan: null, running: null };
    const { result } = renderHook(() => useConventionsPage());
    result.current.setAll("pending", "accepted");
    expect(updateMutate.mock.calls.map(([v]) => v)).toEqual([
      { repoId: "r1", id: "c1", patch: { status: "accepted" } },
      { repoId: "r1", id: "c2", patch: { status: "accepted" } },
    ]);
  });

  it("setRule saves the edited rule, and busyId names the candidate being saved", () => {
    state.updating = { id: "c2" };
    const { result } = renderHook(() => useConventionsPage());
    result.current.setRule("c2", "New rule");
    expect(updateMutate).toHaveBeenCalledWith({ repoId: "r1", id: "c2", patch: { rule: "New rule" } });
    expect(result.current.busyId).toBe("c2");
  });
});
