import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { EvalRunDetail } from "@devdigest/shared";
import { makeEvalRunDetail } from "@/test/fixtures/evals";
import messages from "../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn() as ReturnType<typeof vi.fn> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => apiMock.get(...args) } };
});

import { ApiError } from "@/lib/api";
import { CompareRunsModal } from "./CompareRunsModal";

beforeEach(() => {
  apiMock.get = vi.fn();
});
afterEach(cleanup);

const OLD = "00000000-0000-4000-8000-000000000001";
const NEW = "00000000-0000-4000-8000-000000000002";
const skill = (name: string, version: number, body: string) => ({ name, version, description: "d", body });

function serve(older: Partial<EvalRunDetail>, newer: Partial<EvalRunDetail>) {
  const runs: Record<string, EvalRunDetail> = {
    [OLD]: makeEvalRunDetail({ id: OLD, started_at: "2026-12-01T10:00:00.000Z", recall: 0.78, ...older }),
    [NEW]: makeEvalRunDetail({ id: NEW, started_at: "2026-12-02T10:00:00.000Z", recall: 0.82, ...newer }),
  };
  apiMock.get.mockImplementation((path: string) => {
    const run = runs[path.split("/").pop() as string];
    return run ? Promise.resolve(run) : Promise.reject(new ApiError("gone", 404));
  });
}

function renderCompare(ids: readonly [string, string] = [NEW, OLD]) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <CompareRunsModal runIds={ids} onClose={vi.fn()} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const row = (name: string) => screen.getByRole("rowheader", { name }).closest("tr") as HTMLElement;

describe("CompareRunsModal", () => {
  it("puts the older run first, shows both values, the difference, no difference for a missing value and an uncoloured cost", async () => {
    serve(
      { precision: null, invalid_citations: 1, cost_usd: 0.01 },
      { precision: 0.5, invalid_citations: 3, cost_usd: 0.03, cases_passed: 3, cases_total: 4 },
    );
    renderCompare();
    const recall = within(await screen.findByRole("rowheader", { name: "Recall" }).then((h) => h.closest("tr") as HTMLElement));
    expect(recall.getAllByRole("cell").map((c) => c.textContent)).toEqual(["78%", "82%", "▲ 4 pt"]);
    expect(within(row("Precision")).getAllByRole("cell").map((c) => c.textContent)).toEqual(["n/a", "50%", "no difference"]);
    expect(within(row("Invalid citations")).getByText("▲ 2")).toHaveStyle({ color: "var(--crit)" });
    expect(within(row("Cases passed")).getByText("▲ 2")).toBeInTheDocument();
    const cost = within(row("Cost")).getByText("▲ $0.020");
    expect(cost).not.toHaveStyle({ color: "var(--ok)" });
    expect(cost).not.toHaveStyle({ color: "var(--crit)" });
  });

  it("names three warnings at once above the numbers (AC-44)", async () => {
    serve({ dataset_version: 3, trials: 1 }, { dataset_version: 4, trials: 3, status: "partial" });
    renderCompare();
    const alert = await screen.findByRole("alert", { name: "Warnings" });
    expect(within(alert).getAllByRole("listitem")).toHaveLength(3);
    expect(alert).toHaveTextContent("Different case sets: dataset v3 and v4. The metrics are not directly comparable.");
    expect(alert).toHaveTextContent("Different trials per case: 1 and 3.");
    expect(alert).toHaveTextContent("One compared run is partial");
  });

  it("reads no change for an equal prompt and no warnings for equal runs", async () => {
    serve({}, {});
    renderCompare();
    await screen.findByRole("rowheader", { name: "Recall" });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "System prompt" }).parentElement).toHaveTextContent("no change");
    expect(screen.getByText("No skills in either run.")).toBeInTheDocument();
  });

  it("shows added and removed words with signs and a changed skill whose prompt version is equal (AC-43)", async () => {
    const config = (prompt: string, skills: ReturnType<typeof skill>[]) => ({
      system_prompt: prompt,
      strategy: "single-pass" as const,
      skills,
    });
    serve(
      { config: config("Review the code", [skill("sec", 1, "old text"), skill("gone", 1, "x")]) },
      { config: config("Review the new code", [skill("sec", 1, "new text"), skill("fresh", 1, "y")]) },
    );
    renderCompare();
    await screen.findByRole("heading", { name: "Text of sec" });
    const prompt = screen.getByRole("heading", { name: "System prompt" }).parentElement as HTMLElement;
    expect(prompt.querySelector("ins")).toHaveTextContent("+new");
    expect(prompt.querySelector("del")).toBeNull();
    const text = screen.getByRole("heading", { name: "Text of sec" }).parentElement as HTMLElement;
    expect(text.querySelector("del")).toHaveTextContent("−old");
    expect(text.querySelector("ins")).toHaveTextContent("+new");
    expect(screen.getByText("Added: fresh")).toBeInTheDocument();
    expect(screen.getByText("Removed: gone")).toBeInTheDocument();
    expect(screen.getByText("sec: text changed (v1)")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Text of sec" })).toBeInTheDocument();
  });

  it("shows loading, then a not-found state when a run is gone", async () => {
    serve({}, {});
    renderCompare([OLD, "00000000-0000-4000-8000-000000000009"]);
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(await screen.findByText("This run no longer exists.")).toBeInTheDocument();
  });
});
