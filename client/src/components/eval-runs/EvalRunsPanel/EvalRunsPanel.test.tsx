import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { EVAL_AGENT_ID, makeEvalRun, makeEvalRunDetail } from "@/test/fixtures/evals";
import messages from "../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn() as ReturnType<typeof vi.fn> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => apiMock.get(...args) } };
});

import { EvalMetricCards } from "./EvalMetricCards";
import { EvalRunsPanel } from "./EvalRunsPanel";

beforeEach(() => {
  apiMock.get = vi.fn();
});
afterEach(cleanup);

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

function wrap(node: React.ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        {node}
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const panel = () => wrap(<EvalRunsPanel agentId={EVAL_AGENT_ID} agentName="Security" model="gpt-4.1" caseCount={3} />);

describe("EvalMetricCards", () => {
  it("shows no change line without a previous run, a reason for none, and arrows with words for a real change", () => {
    const run = makeEvalRun({ recall: 0.82, invalid_citations: 2 });
    const { rerender } = wrap(<EvalMetricCards run={run} />);
    expect(screen.getByText("82%")).toBeInTheDocument();
    expect(screen.queryByText("no change")).not.toBeInTheDocument();
    expect(screen.queryByText(/earlier run/)).not.toBeInTheDocument();

    const ui = (previous: ReturnType<typeof makeEvalRun> | null) => (
      <QueryClientProvider client={new QueryClient()}>
        <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
          <EvalMetricCards run={run} previous={previous} />
        </NextIntlClientProvider>
      </QueryClientProvider>
    );
    rerender(ui(null));
    expect(screen.getByText("No earlier run to compare with.")).toBeInTheDocument();
    rerender(ui(makeEvalRun({ dataset_version: 2 })));
    expect(screen.getByText(/different case sets/)).toBeInTheDocument();
    rerender(ui(makeEvalRun({ recall: 0.78, invalid_citations: 0 })));
    expect(screen.getByText("▲ 4 pt")).toBeInTheDocument();
    expect(screen.getByText("▲ 2")).toHaveStyle({ color: "var(--crit)" });
  });
});

describe("EvalRunsPanel", () => {
  it("lists runs, shows no metric cards (the callers place them) and opens the detail", async () => {
    const runs = [
      makeEvalRun({ id: ID(1), started_at: "2026-12-01T10:00:00.000Z", recall: 0.78 }),
      makeEvalRun({ id: ID(2), started_at: "2026-12-02T10:00:00.000Z", recall: 0.82 }),
    ];
    apiMock.get.mockImplementation((path: string) =>
      path.endsWith("/eval-runs") ? Promise.resolve(runs) : Promise.resolve(makeEvalRunDetail({ id: ID(2) })),
    );
    panel();
    expect(screen.getByRole("status")).toHaveTextContent("Loading runs…");
    expect(await screen.findByRole("button", { name: /Open run started 2 Dec/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run evals" })).toBeEnabled();
    expect(screen.queryByRole("region", { name: "Metrics of the latest run" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Open run started 2 Dec/ }));
    expect(await screen.findByText("Must find: src/auth.ts, lines 10–14")).toBeInTheDocument();
  });

  it("shows the empty state and an error with a retry", async () => {
    apiMock.get.mockResolvedValueOnce([]);
    panel();
    expect(await screen.findByText(/No runs/i)).toBeInTheDocument();
    cleanup();
    apiMock.get.mockRejectedValue(new Error("down"));
    panel();
    expect(await screen.findByText("Could not load the runs.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
