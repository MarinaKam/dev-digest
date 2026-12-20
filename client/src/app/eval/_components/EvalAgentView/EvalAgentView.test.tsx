import { cloneElement } from "react";
import type { ReactElement, ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalRunSummary } from "@devdigest/shared";
import { EVAL_AGENT_ID, makeEvalCaseList, makeEvalDashboard, makeEvalRun } from "@/test/fixtures/evals";
import messages from "../../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn() as ReturnType<typeof vi.fn> }));
const paramsMock = vi.hoisted(() => ({ id: "" }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => apiMock.get(...args) } };
});
vi.mock("next/navigation", () => ({ useParams: () => ({ agentId: paramsMock.id }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: ReactElement }) =>
      cloneElement(children, { width: 600, height: 200 } as object) as ReactNode,
  };
});

import { EvalAgentView } from "./EvalAgentView";

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const run = (n: number, o: Partial<EvalRunSummary> = {}) =>
  makeEvalRun({ id: ID(n), started_at: `2026-12-0${n}T10:00:00.000Z`, ...o });

function serve(runs: EvalRunSummary[], agentId = EVAL_AGENT_ID) {
  paramsMock.id = agentId;
  apiMock.get.mockImplementation(async (path: string) => {
    if (path === "/eval/dashboard") return makeEvalDashboard();
    if (path.endsWith("/eval-runs")) return runs;
    if (path.endsWith("/eval-cases")) return makeEvalCaseList();
    throw new Error(`unexpected ${path}`);
  });
}

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalAgentView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  apiMock.get = vi.fn();
});
afterEach(cleanup);

describe("EvalAgentView", () => {
  it("shows loading, then an agent without runs", async () => {
    serve([]);
    renderView();
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();
    expect(await screen.findByText("No finished run yet, so there are no metrics.")).toBeInTheDocument();
    expect(screen.getByText("No finished run to plot yet.")).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Run (all )?evals/ })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Run all evals" })).toBeInTheDocument();
  });

  it("shows an error state and a not-found state for an unknown agent", async () => {
    serve([]);
    apiMock.get.mockRejectedValue(new Error("boom"));
    renderView();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the eval dashboard.");
    cleanup();
    serve([], "99999999-9999-4999-8999-999999999999");
    renderView();
    expect(await screen.findByText("Agent not found")).toBeInTheDocument();
  });

  it("plots one point, with the tooltip fields on focus and hover", async () => {
    serve([run(1, { model: "gpt-4.1", agent_version: 3, dataset_version: 2, trials: 2, cost_usd: 0.5 })]);
    renderView();
    const point = await screen.findByRole("button", { name: /Run started/ });
    expect(screen.getAllByText("Recall").length).toBeGreaterThan(0);
    expect(screen.queryByText(/different case sets \(dataset/)).not.toBeInTheDocument();
    expect(screen.getByText("No earlier run to compare with.")).toBeInTheDocument();

    fireEvent.focus(point);
    const tip = screen.getByRole("tooltip");
    for (const text of ["gpt-4.1", "v3", "v2", "$0.50", "2"]) expect(tip).toHaveTextContent(text);
    fireEvent.blur(point);
    expect(screen.queryByRole("tooltip")).not.toBeInTheDocument();
    fireEvent.mouseEnter(point);
    expect(screen.getByRole("tooltip")).toHaveTextContent("gpt-4.1");
  });

  it("plots only done runs oldest first, warns about two dataset versions, and shows the change", async () => {
    serve([
      run(3, { recall: 0.5, precision: 0.4, dataset_version: 2 }),
      run(1, { recall: 0.8 }),
      run(2, { status: "failed", recall: null }),
    ]);
    renderView();
    const points = await screen.findAllByRole("button", { name: /Run started/ });
    expect(points).toHaveLength(2);
    expect(points[0]).toHaveAccessibleName(/1 Dec 2026/);
    expect(points[1]).toHaveAccessibleName(/3 Dec 2026/);
    expect(screen.getByText(/different case sets \(dataset versions\)/)).toBeInTheDocument();
    // The latest run has another dataset version: no arrow, a reason.
    expect(screen.getByText("The runs use different case sets, so no change is shown.")).toBeInTheDocument();
  });

  it("shows a value below 60% and the change against the previous run", async () => {
    serve([run(1, { recall: 0.8 }), run(2, { recall: 0.25 })]);
    renderView();
    expect(await screen.findAllByRole("button", { name: /Run started/ })).toHaveLength(2);
    expect(screen.getAllByText("25%").length).toBeGreaterThan(0);
    expect(screen.getByText("▼ 55 pt")).toBeInTheDocument();
  });
});
