import React from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement }) =>
      React.cloneElement(children, { width: 600, height: 200 } as object) as ReactNode,
  };
});

import { LineChart, autoRangeOf, axisTicks, buildRows, segmentRuns } from "./LineChart";

const s = (data: (number | null)[]) => ({ name: "recall", color: "red", data });

describe("autoRangeOf", () => {
  it("keeps 0.6..1 when every value is at least 0.6", () => {
    expect(autoRangeOf([s([0.7, 0.9, null])])).toEqual([0.6, 1]);
  });
  it("holds 0.2 by rounding the lowest value down to a tenth", () => {
    const [min, max] = autoRangeOf([s([0.9, 0.25, 0.2])]);
    expect(min).toBeLessThanOrEqual(0.2);
    expect(min).toBe(0.2);
    expect(max).toBe(1);
    expect(autoRangeOf([s([0.55])])[0]).toBe(0.5);
  });
  it("falls back to 0.6..1 when there are no values", () => {
    expect(autoRangeOf([s([null, null])])).toEqual([0.6, 1]);
  });
});

describe("axisTicks", () => {
  it.each([0.6, 0.4, 0.2, 0, 0.5, 0.3])("labels every tick with its own value for the range %s-1", (lo) => {
    const { ticks, domain } = axisTicks(lo, 1);
    expect(ticks.length).toBeGreaterThan(1);
    for (const tick of ticks) expect(Number(tick.toFixed(1))).toBe(tick);
    expect(domain[0]).toBe(ticks[0]);
    expect(domain[0]).toBeLessThanOrEqual(lo);
    expect(ticks.at(-1)).toBe(1);
  });
  it("uses every 0.1 up to a 0.5 range and every 0.2 from the top above it", () => {
    expect(axisTicks(0.6, 1).ticks).toEqual([0.6, 0.7, 0.8, 0.9, 1]);
    expect(axisTicks(0.4, 1).ticks).toEqual([0.4, 0.6, 0.8, 1]);
    expect(axisTicks(0, 1).ticks).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1]);
  });
});

describe("buildRows", () => {
  it("keeps null as a gap, never 0", () => {
    const { rows } = buildRows([s([0.5, null, 0.7])]);
    expect(rows.map((r) => r["recall#0"])).toEqual([0.5, null, 0.7]);
  });
  it("breaks the line between two keys", () => {
    const { rows, lines } = buildRows([s([0.5, 0.6, 0.7, 0.8])], ["v1", "v1", "v2", "v2"]);
    expect(lines.map((l) => l.dataKey)).toEqual(["recall#0", "recall#1"]);
    expect(rows.map((r) => r["recall#0"])).toEqual([0.5, 0.6, null, null]);
    expect(rows.map((r) => r["recall#1"])).toEqual([null, null, 0.7, 0.8]);
  });
  it("starts a new run when a key comes back", () => {
    expect(segmentRuns(3, ["a", "b", "a"])).toEqual([[0, 1], [1, 2], [2, 3]]);
  });
});

describe("LineChart", () => {
  it("draws one line per run", () => {
    const { container } = render(
      <LineChart series={[s([0.5, 0.6, 0.7, 0.8])]} segments={["v1", "v1", "v2", "v2"]} />,
    );
    expect(container.querySelectorAll(".recharts-line")).toHaveLength(2);
  });

  const tip = (
    <LineChart
      series={[s([0.5, 0.6])]}
      pointLabel={(i) => `Run ${i + 1}`}
      renderTooltip={(i) => <span>details {i + 1}</span>}
      legend
    />
  );

  it("shows the tooltip on focus and hides it on blur and Escape", () => {
    render(tip);
    const btn = screen.getByRole("button", { name: "Run 2" });
    fireEvent.focus(btn);
    expect(screen.getByRole("tooltip").textContent).toBe("details 2");
    fireEvent.blur(btn);
    expect(screen.queryByRole("tooltip")).toBeNull();
    fireEvent.focus(btn);
    fireEvent.keyDown(btn, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("shows the tooltip on hover and hides it on leave", () => {
    render(tip);
    const btn = screen.getByRole("button", { name: "Run 1" });
    fireEvent.mouseEnter(btn);
    expect(screen.getByRole("tooltip").textContent).toBe("details 1");
    fireEvent.mouseLeave(btn);
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByText("recall")).toBeTruthy();
  });

  it("gives every chart its own tooltip id", () => {
    render(<><div data-testid="a">{tip}</div><div data-testid="b">{tip}</div></>);
    const [first, second] = screen.getAllByRole("button", { name: "Run 1" });
    fireEvent.focus(first as HTMLElement);
    fireEvent.focus(second as HTMLElement);
    const ids = screen.getAllByRole("tooltip").map((el) => el.id);
    expect(new Set(ids).size).toBe(2);
    expect(ids).not.toContain("line-chart-tooltip");
  });

  it("renders no buttons without a tooltip or label", () => {
    render(<LineChart series={[s([0.5])]} />);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("gives each series its own dash and marker on the lines and in the legend", () => {
    const series = [
      { name: "a", color: "red", data: [0.7, 0.8], marker: "circle" as const },
      { name: "b", color: "red", data: [0.7, 0.8], dash: "6 3", marker: "square" as const },
      { name: "c", color: "red", data: [0.7, 0.8], dash: "2 3", marker: "triangle" as const },
    ];
    const { container } = render(<LineChart series={series} dots legend />);
    const dashes = [...container.querySelectorAll(".recharts-line .recharts-line-curve")].map((p) =>
      p.getAttribute("stroke-dasharray"),
    );
    expect(dashes).toEqual([null, "6 3", "2 3"]);
    const keys = screen.getAllByTestId("legend-key").map((k) => `${k.dataset.dash}|${k.dataset.marker}`);
    expect(new Set(keys).size).toBe(3);
    expect(keys).toEqual(["|circle", "6 3|square", "2 3|triangle"]);
  });

  it("draws no marker for a gap: one marker per non-null value in every series", () => {
    const series = [
      { name: "a", color: "red", data: [0.7, 0.8, 0.9, null], marker: "circle" as const },
      { name: "b", color: "blue", data: [0.5, null, 0.6, 0.7], marker: "triangle" as const },
      { name: "c", color: "green", data: [0.6, 0.65, 0.7, 0.75], marker: "diamond" as const },
    ];
    const { container } = render(<LineChart series={series} segments={["v1", "v1", "v2", "v2"]} dots />);
    const lines = [...container.querySelectorAll(".recharts-line")];
    expect(lines).toHaveLength(6);
    const counts = lines.map((l) => l.querySelectorAll("path[transform^='translate(']").length);
    // per series, one line per segment: a, b, c
    expect(counts).toEqual([2, 1, 1, 2, 2, 2]);
    for (const m of container.querySelectorAll("path[transform^='translate(']")) {
      expect(m.getAttribute("transform")).not.toMatch(/null|NaN|undefined/);
    }
  });

  it("keeps a series without dash or marker solid", () => {
    const { container } = render(<LineChart series={[s([0.5, 0.6])]} dots legend />);
    expect(container.querySelector(".recharts-line-curve")?.getAttribute("stroke-dasharray")).toBeNull();
    expect(screen.getByTestId("legend-key").dataset.dash).toBe("");
  });
});
