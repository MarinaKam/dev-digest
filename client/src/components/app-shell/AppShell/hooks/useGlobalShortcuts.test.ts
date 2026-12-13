import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, renderHook } from "@testing-library/react";
import { G_NAV_TIMEOUT_MS } from "../constants";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("@/lib/repo-context", () => ({ useActiveRepo: () => ({ repoId: "r1" }) }));

import { useGlobalShortcuts } from "./useGlobalShortcuts";

const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(window, { key, ...init });

function setup() {
  const handlers = { onOpenPalette: vi.fn(), onOpenHelp: vi.fn() };
  const hook = renderHook(() => useGlobalShortcuts(handlers));
  return { ...handlers, hook };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  push.mockClear();
});

describe("useGlobalShortcuts", () => {
  it("Cmd+K opens the palette and ? opens help", () => {
    const { onOpenPalette, onOpenHelp } = setup();
    press("k", { metaKey: true });
    press("?");
    expect(onOpenPalette).toHaveBeenCalledTimes(1);
    expect(onOpenHelp).toHaveBeenCalledTimes(1);
  });

  it("g then p opens the active repo's pull requests, once", () => {
    setup();
    press("g");
    press("p");
    press("p");
    expect(push).toHaveBeenCalledTimes(1);
    expect(push).toHaveBeenCalledWith("/repos/r1/pulls");
  });

  it("a g sequence expires after the timeout", () => {
    setup();
    press("g");
    vi.advanceTimersByTime(G_NAV_TIMEOUT_MS + 1);
    press("p");
    expect(push).not.toHaveBeenCalled();
  });

  it("stops listening on unmount", () => {
    const { onOpenHelp, hook } = setup();
    hook.unmount();
    press("?");
    expect(onOpenHelp).not.toHaveBeenCalled();
  });
});
