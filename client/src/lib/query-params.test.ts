import { describe, it, expect, beforeEach, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "", pathname: "/repos/r1/pulls/7" }));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));

import { useQueryParams } from "./query-params";

beforeEach(() => {
  nav.replace.mockClear();
  nav.search = "";
});

describe("useQueryParams.setMany", () => {
  it("setMany: one router.replace, keeps order=original", () => {
    nav.search = "tab=findings&order=original";
    const { result } = renderHook(() => useQueryParams());
    result.current.setMany({ tab: "diff", file: "src/a b.ts", line: "12" });
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.replace).toHaveBeenCalledWith(
      "/repos/r1/pulls/7?tab=diff&order=original&file=src%2Fa+b.ts&line=12",
    );
  });

  it("setMany keeps other params", () => {
    nav.search = "trace=run-1&blast=graph";
    const { result } = renderHook(() => useQueryParams());
    result.current.setMany({ tab: "diff" });
    expect(nav.replace).toHaveBeenCalledWith("/repos/r1/pulls/7?trace=run-1&blast=graph&tab=diff");
  });

  it("removes a parameter for null and leaves a bare path when none remain", () => {
    nav.search = "file=a.ts&line=3";
    const { result } = renderHook(() => useQueryParams());
    result.current.setMany({ file: null, line: null });
    expect(nav.replace).toHaveBeenCalledWith("/repos/r1/pulls/7");
  });
});
