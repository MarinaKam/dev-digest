import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { COPY_FEEDBACK_MS, useCopyFeedback } from "./useCopyFeedback";

function stubClipboard(writeText: (t: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
}

describe("useCopyFeedback", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("copies the text, shows copied, and returns to idle after 2 s", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    stubClipboard(writeText);
    const { result } = renderHook(() => useCopyFeedback());

    await act(async () => {
      await result.current.copy("pnpm dev");
    });
    expect(writeText).toHaveBeenCalledWith("pnpm dev");
    expect(result.current.status).toBe("copied");

    act(() => {
      vi.advanceTimersByTime(COPY_FEEDBACK_MS - 1);
    });
    expect(result.current.status).toBe("copied");
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current.status).toBe("idle");
  });

  it("shows failed when the clipboard rejects, then returns to idle", async () => {
    stubClipboard(vi.fn().mockRejectedValue(new Error("denied")));
    const { result } = renderHook(() => useCopyFeedback());

    await act(async () => {
      await result.current.copy("x");
    });
    expect(result.current.status).toBe("failed");
    act(() => {
      vi.advanceTimersByTime(COPY_FEEDBACK_MS);
    });
    expect(result.current.status).toBe("idle");
  });
});
