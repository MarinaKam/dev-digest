import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useRowDrag } from "./useRowDrag";

describe("useRowDrag", () => {
  it("tracks the dragged and the hovered row, moves on drop and resets", () => {
    const onMove = vi.fn();
    const { result } = renderHook(() => useRowDrag(onMove));
    act(() => result.current.start(2));
    act(() => result.current.hover(0));
    expect(result.current.from).toBe(2);
    expect(result.current.over).toBe(0);
    act(() => result.current.drop(0));
    expect(onMove).toHaveBeenCalledWith(2, 0);
    expect(result.current.from).toBeNull();
    expect(result.current.over).toBeNull();
  });

  it("a drop without a drag moves nothing", () => {
    const onMove = vi.fn();
    const { result } = renderHook(() => useRowDrag(onMove));
    act(() => result.current.drop(1));
    expect(onMove).not.toHaveBeenCalled();
  });

  it("end cancels a drag without moving", () => {
    const onMove = vi.fn();
    const { result } = renderHook(() => useRowDrag(onMove));
    act(() => result.current.start(1));
    act(() => result.current.end());
    expect(result.current.from).toBeNull();
    expect(onMove).not.toHaveBeenCalled();
  });
});
