import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { makeEvalRunDetail, makeEvalTrialResult, EVAL_CASE_ID } from "@/test/fixtures/evals";
import { makeFinding } from "@/test/fixtures/smart-diff";
import messages from "../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ get: vi.fn() as ReturnType<typeof vi.fn> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, get: (...args: unknown[]) => apiMock.get(...args) } };
});

import { ApiError } from "@/lib/api";
import { RunDetailModal } from "./RunDetailModal";

beforeEach(() => {
  apiMock.get = vi.fn();
});
afterEach(cleanup);

function renderModal() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <RunDetailModal runId="run-1" onClose={vi.fn()} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("RunDetailModal", () => {
  it("shows the expectation, labelled kept findings, dropped findings with the reason and a trial error (AC-39)", async () => {
    const f = (id: string, title: string) => makeFinding({ id, title, rationale: "<b>not html</b>" });
    apiMock.get.mockResolvedValue(
      makeEvalRunDetail({
        results: [
          makeEvalTrialResult({
            trial: 1,
            pass: true,
            kept: [
              { finding: f("k1", "Matched one"), label: "match" },
              { finding: f("k2", "Near one"), label: "in_zone" },
              { finding: f("k3", "Loose one"), label: "unlabelled" },
            ],
            dropped: [{ finding: f("d1", "Made-up line"), reason: "line not in the diff" }],
          }),
          makeEvalTrialResult({ case_id: EVAL_CASE_ID, trial: 2, status: "error", pass: null, error: "provider timed out" }),
        ],
      }),
    );
    renderModal();
    expect(await screen.findByText("Must find: src/auth.ts, lines 10–14")).toBeInTheDocument();
    expect(screen.getByText("SQL injection in login")).toBeInTheDocument();
    for (const [title, label] of [["Matched one", "Match"], ["Near one", "In zone"], ["Loose one", "Unlabelled"]]) {
      const item = screen.getByText(title as string).closest("li") as HTMLElement;
      expect(within(item).getByText(label as string)).toBeInTheDocument();
    }
    expect(screen.getByText("Dropped because: line not in the diff")).toBeInTheDocument();
    expect(screen.getByText("Trial 2: Error")).toBeInTheDocument();
    expect(screen.getByText("Error: provider timed out")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });

  it("shows loading, then a not-found message for a 404 without a retry", async () => {
    apiMock.get.mockRejectedValue(new ApiError("gone", 404));
    renderModal();
    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(await screen.findByText("This run no longer exists.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  it("shows a retry for another error", async () => {
    apiMock.get.mockRejectedValue(new ApiError("boom", 500));
    renderModal();
    expect(await screen.findByText("Could not load the run.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
