import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import agentsMessages from "../../../../../../../../messages/en/agents.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import evalCaseMessages from "../../../../../../../../messages/en/evalCase.json";
import { EVAL_AGENT_ID, makeEvalCase, makeEvalCaseList, makeEvalRun } from "@/test/fixtures/evals";
import { TABS } from "../../../constants";

const hooks = vi.hoisted(() => ({
  cases: {} as Record<string, unknown>,
  runs: {} as Record<string, unknown>,
}));

vi.mock("@/lib/hooks/evals", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/evals")>()),
  useEvalCases: () => hooks.cases,
  useEvalRuns: () => hooks.runs,
}));

import { EvalsTab } from "./EvalsTab";

afterEach(cleanup);

const AGENT = {
  id: EVAL_AGENT_ID,
  name: "Security",
  provider: "openai",
  model: "gpt-4.1",
} as Agent;

const query = (data: unknown, extra: Record<string, unknown> = {}) => ({
  data,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  ...extra,
});

function renderTab() {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider
        locale="en"
        messages={{ agents: agentsMessages, eval: evalMessages, evalCase: evalCaseMessages }}
      >
        <EvalsTab agent={AGENT} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("EvalsTab", () => {
  beforeEach(() => {
    hooks.cases = query(makeEvalCaseList({ dataset_version: 3, cases: [makeEvalCase()] }));
    hooks.runs = query([makeEvalRun()]);
  });

  it("has an evals tab key", () => {
    expect(TABS.map((tb) => tb.key)).toContain("evals");
  });

  it("shows the dataset version, the dashboard link, the metrics and the cases", () => {
    renderTab();
    expect(screen.getByText("Dataset v3")).toBeInTheDocument();
    const link = screen.getByRole("link", { name: "View full dashboard" });
    expect(link).toHaveAttribute("href", `/eval/${EVAL_AGENT_ID}`);
    expect(link).toHaveTextContent("View full dashboard →");
    expect(screen.getByLabelText(evalMessages.metrics.label)).toBeInTheDocument();
    expect(screen.queryByText(/No run with metrics yet/)).not.toBeInTheDocument();
  });

  it("has exactly one Run all evals button, in the case list header left of New eval case", () => {
    renderTab();
    expect(screen.getAllByRole("button", { name: /Run (all )?evals/ })).toHaveLength(1);
    const run = screen.getByRole("button", { name: "Run all evals" });
    expect(run).toBeEnabled();
    const header = run.closest("section") as HTMLElement;
    const order = within(header).getAllByRole("button").map((b) => b.textContent);
    expect(order.indexOf("Run all evals")).toBeGreaterThanOrEqual(0);
    expect(order.indexOf("Run all evals")).toBeLessThan(order.indexOf("New eval case"));
  });

  it("disables the run button with its hint without cases and during a run", () => {
    hooks.cases = query(makeEvalCaseList({ cases: [] }));
    const { unmount } = renderTab();
    const none = screen.getByRole("button", { name: "Run all evals" });
    expect(none).toBeDisabled();
    expect(none).toHaveAccessibleDescription(/Add at least one eval case/);
    unmount();
    hooks.cases = query(makeEvalCaseList());
    hooks.runs = query([makeEvalRun({ status: "running" })]);
    renderTab();
    const busy = screen.getByRole("button", { name: "Running…" });
    expect(busy).toBeDisabled();
    expect(busy).toHaveAccessibleDescription(/already in progress/);
  });

  it("shows the loading state", () => {
    hooks.cases = query(undefined, { isLoading: true });
    renderTab();
    expect(screen.getByRole("status")).toHaveTextContent("Loading evals");
  });

  it("shows the error state with a retry", () => {
    const refetch = vi.fn();
    hooks.cases = query(undefined, { isError: true, refetch });
    renderTab();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load the eval cases.");
    screen.getByRole("button", { name: "Retry" }).click();
    expect(refetch).toHaveBeenCalled();
  });

  it("shows the empty case list when the agent has no cases", () => {
    hooks.cases = query(makeEvalCaseList({ cases: [] }));
    renderTab();
    expect(screen.getByText(evalCaseMessages.list.empty)).toBeInTheDocument();
  });

  it("shows a no-metrics hint when there is no run with metrics", () => {
    hooks.runs = query([]);
    renderTab();
    expect(screen.getByText(/No run with metrics yet/)).toBeInTheDocument();
    expect(screen.queryByLabelText(evalMessages.metrics.label)).not.toBeInTheDocument();
  });
});
