import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useCopyToClipboard } from "./useCopyToClipboard";

const writeText = vi.fn(async () => {});

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  vi.useRealTimers();
  writeText.mockClear();
});

describe("useCopyToClipboard", () => {
  it("writes the text and shows copied until the reset time passes", () => {
    const { result } = renderHook(() => useCopyToClipboard(1500));
    expect(result.current.copied).toBe(false);
    act(() => result.current.copy("raw output"));
    expect(writeText).toHaveBeenCalledWith("raw output");
    expect(result.current.copied).toBe(true);
    act(() => vi.advanceTimersByTime(1499));
    expect(result.current.copied).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(result.current.copied).toBe(false);
  });

  it("unmounting while copied clears the pending reset", () => {
    const { result, unmount } = renderHook(() => useCopyToClipboard(1500));
    act(() => result.current.copy("raw output"));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("a second copy within the window restarts the full window", () => {
    const { result } = renderHook(() => useCopyToClipboard(1500));
    act(() => result.current.copy("first"));
    act(() => vi.advanceTimersByTime(1000));
    act(() => result.current.copy("second"));
    act(() => vi.advanceTimersByTime(1000));
    expect(result.current.copied).toBe(true);
    act(() => vi.advanceTimersByTime(500));
    expect(result.current.copied).toBe(false);
  });

  it("does not throw where the browser offers no clipboard", () => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    const { result } = renderHook(() => useCopyToClipboard(100));
    act(() => result.current.copy("x"));
    expect(result.current.copied).toBe(true);
  });
});
