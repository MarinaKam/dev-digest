import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { useTimeAgo } from "./useTimeAgo";

const NOW = new Date("2026-11-28T12:00:00.000Z");

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{}}>
      {children}
    </NextIntlClientProvider>
  );
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useTimeAgo", () => {
  it("formats a past time relative to now", () => {
    const { result } = renderHook(() => useTimeAgo(), { wrapper });
    expect(result.current(new Date(NOW.getTime() - 5 * 60_000).toISOString())).toBe("5 minutes ago");
  });

  it("shows a time ahead of the browser clock as now, never in the future", () => {
    const { result } = renderHook(() => useTimeAgo(), { wrapper });
    expect(result.current(new Date(NOW.getTime() + 55_000).toISOString())).toBe("now");
  });
});
