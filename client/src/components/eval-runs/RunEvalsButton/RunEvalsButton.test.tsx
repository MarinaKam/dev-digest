import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { makeEvalRun, EVAL_AGENT_ID } from "@/test/fixtures/evals";
import messages from "../../../../messages/en/eval.json";

const apiMock = vi.hoisted(() => ({ post: vi.fn() as ReturnType<typeof vi.fn> }));
vi.mock("@/lib/api", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api")>("@/lib/api");
  return { ...actual, api: { ...actual.api, post: (...args: unknown[]) => apiMock.post(...args) } };
});

import { ApiError } from "@/lib/api";
import { RunEvalsButton, type RunEvalsButtonProps } from "./RunEvalsButton";

beforeEach(() => {
  apiMock.post = vi.fn();
});
afterEach(cleanup);

function renderButton(props: Partial<RunEvalsButtonProps> = {}) {
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
        <RunEvalsButton agentId={EVAL_AGENT_ID} agentName="Security" model="gpt-4.1" caseCount={3} {...props} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const open = () => fireEvent.click(screen.getByRole("button", { name: "Run all evals" }));

describe("RunEvalsButton", () => {
  it("is disabled with a hint when the agent has no cases (AC-25)", () => {
    renderButton({ caseCount: 0 });
    const button = screen.getByRole("button", { name: "Run all evals" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Add at least one eval case to run evals.");
  });

  it("positions the wrapper so the hidden hint cannot stretch the page", () => {
    renderButton({ caseCount: 0 });
    expect(screen.getByRole("button", { name: "Run all evals" }).parentElement).toHaveStyle({ position: "relative" });
  });

  it("is disabled with a hint during a run", () => {
    renderButton({ running: true });
    const button = screen.getByRole("button", { name: "Running…" });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("A run is already in progress for this agent.");
  });

  it("shows agent, model, cases, the smallest call count and what is not sent (AC-20)", () => {
    renderButton();
    open();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Security", { selector: "strong" })).toBeInTheDocument();
    expect(screen.getByText("gpt-4.1")).toBeInTheDocument();
    expect(screen.getByText(/At least 3 model calls/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Trials per case"), { target: { value: "4" } });
    expect(screen.getByText(/At least 12 model calls/)).toBeInTheDocument();
    expect(screen.getByText(/per-file review strategy adds calls/)).toBeInTheDocument();
    for (const item of ["repository map", "callers", "intent", "project context"]) {
      expect(screen.getByText(new RegExp(item))).toBeInTheDocument();
    }
  });

  it("sends nothing on cancel", () => {
    renderButton();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(apiMock.post).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts the run with the chosen trials only after confirm, then closes", async () => {
    const run = makeEvalRun({ status: "running" });
    apiMock.post.mockResolvedValue(run);
    const onStarted = vi.fn();
    renderButton({ onStarted });
    open();
    expect(apiMock.post).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Trials per case"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    await waitFor(() => expect(onStarted).toHaveBeenCalledWith(run));
    expect(apiMock.post).toHaveBeenCalledWith(`/agents/${EVAL_AGENT_ID}/eval-runs`, { trials: 2 });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("words 409 eval_run_in_progress in the dialog and keeps it open", async () => {
    apiMock.post.mockImplementation(() => new Promise((_, reject) => setTimeout(() => reject(new ApiError("conflict", 409, "eval_run_in_progress")), 0)));
    renderButton();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A run is already in progress for this agent. Wait");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("words 429 in the dialog", async () => {
    apiMock.post.mockImplementation(() => new Promise((_, reject) => setTimeout(() => reject(new ApiError("slow down", 429, "rate_limited")), 0)));
    renderButton();
    open();
    fireEvent.click(screen.getByRole("button", { name: "Start run" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Too many runs were started");
  });
});
