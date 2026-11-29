import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";

const m = vi.hoisted(() => ({
  eventsFor: [] as string[][],
  liveRunning: true,
  traceEnabled: [] as boolean[],
  trace: undefined as unknown,
}));

vi.mock("@/lib/hooks/reviews", () => ({
  useRunEvents: (ids: string[]) => {
    m.eventsFor.push(ids);
    return { events: [{ t: "0.1", kind: "info", msg: "streamed" }], running: m.liveRunning };
  },
}));
vi.mock("@/lib/hooks/trace", () => ({
  useRunTrace: (_id: string, enabled: boolean) => {
    m.traceEnabled.push(enabled);
    return { data: m.trace, isLoading: false };
  },
}));

import { useRunTraceData } from "./useRunTraceData";

beforeEach(() => {
  Object.assign(m, { eventsFor: [], liveRunning: true, traceEnabled: [], trace: undefined });
});

describe("useRunTraceData", () => {
  it("a running run opens on the live log, streams its events and waits for the trace", () => {
    const { result } = renderHook(() => useRunTraceData("run-1", true));
    expect(result.current.tab).toBe("log");
    expect(m.eventsFor.at(-1)).toEqual(["run-1"]);
    expect(m.traceEnabled.at(-1)).toBe(false);
    expect(result.current.stillRunning).toBe(true);
    expect(result.current.log).toEqual([{ t: "0.1", k: "info", m: "streamed" }]);
  });

  it("loads the trace once the stream reports the run finished", () => {
    m.liveRunning = false;
    const { result } = renderHook(() => useRunTraceData("run-1", true));
    expect(result.current.stillRunning).toBe(false);
    expect(m.traceEnabled.at(-1)).toBe(true);
  });

  it("a historical run opens on the trace, streams nothing and shows the persisted log", () => {
    m.trace = { log: [{ t: "1.0", kind: "result", msg: "persisted" }] };
    const { result } = renderHook(() => useRunTraceData("run-1", false));
    expect(result.current.tab).toBe("trace");
    expect(m.eventsFor.at(-1)).toEqual([]);
    expect(result.current.log).toEqual([{ t: "1.0", k: "result", m: "persisted" }]);
  });
});
