import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { RESYNC_POLL_TIMEOUT_MS } from "../constants";

interface IndexState {
  updatedAt: string;
  lastIndexedSha: string;
}

const refreshBlast = vi.hoisted(() => vi.fn());
const statusPoll = vi.hoisted(() => vi.fn());
const state = vi.hoisted(() => ({ data: undefined as IndexState | undefined }));

vi.mock("@/lib/hooks/blast", () => ({ useRefreshBlast: () => refreshBlast }));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: (_repoId: string, poll: boolean) => {
    statusPoll(poll);
    return { data: state.data };
  },
  // The resync POST succeeds at once; the hook then starts waiting for the index to move.
  useResyncRepoIntel: () => ({
    mutate: (_vars: undefined, opts: { onSuccess: () => void }) => opts.onSuccess(),
    isPending: false,
  }),
}));

import { useBlastResync } from "./useBlastResync";

const BASELINE: IndexState = { updatedAt: "2026-12-01T10:00:00.000Z", lastIndexedSha: "aaa111" };

beforeEach(() => {
  vi.useFakeTimers();
  state.data = BASELINE;
});

afterEach(() => {
  vi.useRealTimers();
  refreshBlast.mockClear();
  statusPoll.mockClear();
});

describe("useBlastResync", () => {
  it("waits with resyncing true, then refreshes the blast radius once when the index moves", () => {
    const { result, rerender } = renderHook(() => useBlastResync("r1", "pr1"));
    expect(result.current.resyncing).toBe(false);

    act(() => result.current.resync());
    expect(result.current.resyncing).toBe(true);
    expect(statusPoll).toHaveBeenLastCalledWith(true);
    expect(refreshBlast).not.toHaveBeenCalled();

    // Same index state while polling: still waiting.
    rerender();
    expect(result.current.resyncing).toBe(true);
    expect(refreshBlast).not.toHaveBeenCalled();

    // A new index row: the SHA advanced, so the refresh fires and the wait ends.
    state.data = { ...BASELINE, lastIndexedSha: "bbb222" };
    rerender();
    expect(refreshBlast).toHaveBeenCalledTimes(1);
    expect(result.current.resyncing).toBe(false);
    expect(statusPoll).toHaveBeenLastCalledWith(false);

    // The pending timeout was cleared: no second refresh later.
    act(() => {
      vi.advanceTimersByTime(RESYNC_POLL_TIMEOUT_MS);
    });
    expect(refreshBlast).toHaveBeenCalledTimes(1);
  });

  it("also treats a changed updatedAt alone as the index having moved", () => {
    const { result, rerender } = renderHook(() => useBlastResync("r1", "pr1"));
    act(() => result.current.resync());

    state.data = { ...BASELINE, updatedAt: "2026-12-01T10:05:00.000Z" };
    rerender();

    expect(refreshBlast).toHaveBeenCalledTimes(1);
    expect(result.current.resyncing).toBe(false);
  });

  it("gives up after the timeout when nothing changes: refreshes anyway and stops polling", () => {
    const { result } = renderHook(() => useBlastResync("r1", "pr1"));
    act(() => result.current.resync());

    act(() => {
      vi.advanceTimersByTime(RESYNC_POLL_TIMEOUT_MS - 1);
    });
    expect(result.current.resyncing).toBe(true);
    expect(refreshBlast).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(refreshBlast).toHaveBeenCalledTimes(1);
    expect(result.current.resyncing).toBe(false);
    expect(statusPoll).toHaveBeenLastCalledWith(false);

    act(() => {
      vi.advanceTimersByTime(RESYNC_POLL_TIMEOUT_MS);
    });
    expect(refreshBlast).toHaveBeenCalledTimes(1);
  });
});
