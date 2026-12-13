import { describe, expect, it, vi } from "vitest";
import { act, fireEvent, renderHook } from "@testing-library/react";
import { usePopover } from "./usePopover";

function setup() {
  const onOpenChange = vi.fn();
  const root = document.createElement("span");
  document.body.appendChild(root);
  const hook = renderHook(() => {
    const p = usePopover(onOpenChange);
    p.rootRef.current = root;
    return p;
  });
  return { hook, root, onOpenChange };
}

describe("usePopover", () => {
  it("opens on hover and reports each change", () => {
    const { hook, onOpenChange } = setup();
    expect(hook.result.current.open).toBe(false);
    act(() => hook.result.current.setHovered(true));
    expect(hook.result.current.open).toBe(true);
    expect(hook.result.current.place).not.toBeNull();
    expect(onOpenChange).toHaveBeenLastCalledWith(true);
  });

  it("a pinned list stays open without hover and closes on Escape", () => {
    const { hook } = setup();
    act(() => hook.result.current.togglePin());
    expect(hook.result.current.open).toBe(true);
    act(() => {
      fireEvent.keyDown(window, { key: "Escape" });
    });
    expect(hook.result.current.open).toBe(false);
  });

  it("a click inside keeps a pinned list open, a click outside closes it", () => {
    const { hook, root } = setup();
    act(() => hook.result.current.togglePin());
    act(() => {
      fireEvent.mouseDown(root);
    });
    expect(hook.result.current.open).toBe(true);
    act(() => {
      fireEvent.mouseDown(document.body);
    });
    expect(hook.result.current.open).toBe(false);
  });

  it("a page scroll closes even a hovered list", () => {
    const { hook } = setup();
    act(() => hook.result.current.setHovered(true));
    act(() => {
      fireEvent.scroll(document);
    });
    expect(hook.result.current.open).toBe(false);
  });

  it("measures the trigger only while open: never when closed, not again on close", () => {
    const { hook, root } = setup();
    const measure = vi.spyOn(root, "getBoundingClientRect");
    hook.rerender();
    expect(measure).not.toHaveBeenCalled();
    expect(hook.result.current.place).toBeNull();
    act(() => hook.result.current.setHovered(true));
    expect(measure).toHaveBeenCalledTimes(1);
    act(() => hook.result.current.setHovered(false));
    hook.rerender();
    expect(measure).toHaveBeenCalledTimes(1);
  });

  it("close shuts a pinned and hovered list", () => {
    const { hook } = setup();
    act(() => {
      hook.result.current.setHovered(true);
      hook.result.current.togglePin();
    });
    act(() => hook.result.current.close());
    expect(hook.result.current.open).toBe(false);
  });
});
