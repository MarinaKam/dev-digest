import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NAV } from "@devdigest/ui";
import { activeKeyFor } from "@/components/app-shell/AppShell/helpers";
import { EVAL_AGENT_ID, makeEvalDashboard, makeEvalRun } from "@/test/fixtures/evals";
import messages from "../../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn() as ReturnType<typeof vi.fn> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => apiMock.get(...args) } };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { EvalDashboardView } from "./EvalDashboardView";

beforeEach(() => {
  apiMock.get = vi.fn();
});
afterEach(cleanup);

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <EvalDashboardView />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("EvalDashboardView", () => {
  it("shows loading, then the agents with a latest run or none, and the feed without a trials column", async () => {
    const other = "11111111-1111-4111-8111-111111111111";
    apiMock.get.mockResolvedValue(
      makeEvalDashboard({
        agents: [
          { id: EVAL_AGENT_ID, name: "Security", model: "gpt-4.1", latest_run: makeEvalRun() },
          { id: other, name: "Style", model: "gpt-4.1", latest_run: null },
        ],
        recent_runs: [makeEvalRun({ cost_usd: null, cost_complete: false })],
      }),
    );
    renderView();
    expect(screen.getByRole("status", { name: "Loading…" })).toBeInTheDocument();

    const link = await screen.findByRole("link", { name: "Open the eval page of Security" });
    expect(link).toHaveAttribute("href", `/eval/${EVAL_AGENT_ID}`);
    expect(screen.getByText("No runs yet")).toBeInTheDocument();

    const feed = within(screen.getByRole("table"));
    for (const name of ["Started", "Status", "Model", "Prompt", "Dataset", "Recall", "Precision", "Grounding pass rate", "Invalid citations", "Cases passed", "Cost"]) {
      expect(feed.getByRole("columnheader", { name })).toBeInTheDocument();
    }
    expect(feed.queryByRole("columnheader", { name: "Trials" })).not.toBeInTheDocument();
    expect(feed.getByText("80%")).toBeInTheDocument();
    expect(feed.getByText("1 / 1")).toBeInTheDocument();
    expect(feed.getByText("unknown")).toBeInTheDocument();
  });

  it("shows an error with a retry", async () => {
    apiMock.get.mockRejectedValue(new Error("boom"));
    renderView();
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not load the eval dashboard.");
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });

  it("keeps the sidebar entry active on its pages", () => {
    const entry = NAV.flatMap((g) => g.items).find((i) => i.href === "/eval");
    expect(entry?.key).toBe("eval");
    expect(activeKeyFor("/eval")).toBe(entry?.key);
    expect(activeKeyFor("/eval/x")).toBe(entry?.key);
  });
});
