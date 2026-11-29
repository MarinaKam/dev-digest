import type { ReactNode } from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { makeApiError } from "@/test/fixtures/api-errors";
import { makeRunTrace } from "@/test/fixtures/runs";

const apiMock = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/api")>()),
  api: apiMock,
}));

import { useRunTrace } from "./trace";

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

afterEach(() => {
  cleanup();
  apiMock.get.mockReset();
});

describe("useRunTrace", () => {
  it("returns the stored trace", async () => {
    const trace = makeRunTrace();
    apiMock.get.mockResolvedValue(trace);
    const { result } = renderHook(() => useRunTrace("r1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(trace);
  });

  it("reads a missing trace as no trace, not as an error", async () => {
    apiMock.get.mockRejectedValue(
      makeApiError(404, { error: { code: "not_found", message: "Run trace not found" } }),
    );
    const { result } = renderHook(() => useRunTrace("r1"), { wrapper });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toBeNull();
  });

  it("keeps any other failure an error", async () => {
    apiMock.get.mockRejectedValue(makeApiError(500, { error: { code: "internal_error", message: "boom" } }));
    const { result } = renderHook(() => useRunTrace("r1"), { wrapper });
    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
