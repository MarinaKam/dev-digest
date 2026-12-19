import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../messages/en/evalCase.json";
import type { EvalCase } from "@devdigest/shared";
import { makeEvalCase } from "@/test/fixtures/evals";
import { CaseList } from "./CaseList";

const deleteAsync = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hooks/evals", () => ({ useDeleteEvalCase: () => ({ mutateAsync: deleteAsync, isPending: false }) }));

const RUN = "2c7e9a10-5d3b-4f6a-8b1e-3a9c0d4e5f60";
const outcome = (o: Partial<NonNullable<EvalCase["last_outcome"]>>): NonNullable<EvalCase["last_outcome"]> => ({
  source: "run", run_id: RUN, outcome: "passed" as const, trials: 1, trials_passed: 1, matched: 1, outdated: false, ...o,
});
const ID = (n: number) => `9d8c7b6a-1e2f-4a3b-9c4d-5e6f7a8b9c0${n}`;
const wholeFile = { type: "must_not_flag" as const, file: "src/b.ts", start_line: null, end_line: null };

beforeEach(() => deleteAsync.mockReset().mockResolvedValue(undefined));
afterEach(cleanup);

function renderList(cases: EvalCase[], onNew = vi.fn(), onEdit = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ evalCase: messages }}>
      <CaseList cases={cases} onNew={onNew} onEdit={onEdit} />
    </NextIntlClientProvider>,
  );
  return { onNew, onEdit };
}

const row = (name: string) => screen.getByText(name).closest("li") as HTMLElement;

describe("CaseList", () => {
  it("counts passing only over cases with an outcome and shows every outcome of a row", () => {
    renderList([
      makeEvalCase({ id: ID(1), name: "passed-one", last_outcome: outcome({}) }),
      makeEvalCase({ id: ID(2), name: "passed-two", last_outcome: outcome({}) }),
      makeEvalCase({ id: ID(3), name: "passed-three", last_outcome: outcome({}) }),
      makeEvalCase({ id: ID(4), name: "failed-one", last_outcome: outcome({ outcome: "failed", trials_passed: 0, matched: 0 }) }),
      makeEvalCase({ id: ID(5), name: "failed-two", last_outcome: outcome({ outcome: "failed", trials_passed: 0, matched: 0, outdated: true }) }),
      makeEvalCase({ id: ID(6), name: "never", last_outcome: null }),
      makeEvalCase({ id: ID(7), name: "errored", last_outcome: outcome({ outcome: "error", trials_passed: 0, matched: 0 }) }),
      makeEvalCase({ id: ID(8), name: "several", last_outcome: outcome({ outcome: "failed", trials: 3, trials_passed: 2 }) }),
      makeEvalCase({ id: ID(9), name: "silent", expectation: wholeFile, last_outcome: outcome({ outcome: "failed", trials_passed: 0, matched: 2 }) }),
    ]);
    expect(screen.getByText("3 / 8 passing")).toBeInTheDocument();
    expect(screen.getByText("9 cases")).toBeInTheDocument();
    expect(within(row("failed-one")).getByText("Failed")).toBeInTheDocument();
    expect(within(row("failed-one")).getByText("expected 1 finding, got 0")).toBeInTheDocument();
    expect(within(row("failed-one")).queryByText("changed since the last run")).not.toBeInTheDocument();
    expect(within(row("failed-two")).getByText("changed since the last run")).toBeInTheDocument();
    expect(within(row("never")).getByText("never run")).toBeInTheDocument();
    expect(within(row("errored")).getByText("Error")).toBeInTheDocument();
    expect(within(row("several")).getByText("passed 2 of 3 trials")).toBeInTheDocument();
    expect(within(row("silent")).getByText("expected no findings, got 2")).toBeInTheDocument();
    expect(within(row("silent")).getByText(/whole file/)).toBeInTheDocument();
    expect(within(row("passed-one")).getByText(/src\/auth.ts · 10-14/)).toBeInTheDocument();
    expect(within(row("passed-one")).getByText("CRITICAL")).toBeInTheDocument();
  });

  it("opens New and Edit, and deletes only after a confirmation", async () => {
    const evalCase = makeEvalCase();
    const { onNew, onEdit } = renderList([evalCase]);
    fireEvent.click(screen.getByRole("button", { name: "New eval case" }));
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    expect(onNew).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith(evalCase);

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(deleteAsync).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(screen.getByText("Past runs keep their copy of this case.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Delete case" }));
    await waitFor(() => expect(deleteAsync).toHaveBeenCalledWith(evalCase.id));
  });

  it("marks an outcome that comes from a saved test run, and only that one", () => {
    renderList([
      makeEvalCase({ id: ID(1), name: "from-run", last_outcome: outcome({}) }),
      makeEvalCase({ id: ID(2), name: "from-trial", last_outcome: outcome({ source: "trial", run_id: null }) }),
    ]);
    expect(within(row("from-trial")).getByText("test run")).toBeInTheDocument();
    expect(within(row("from-trial")).getByText("Passed")).toBeInTheDocument();
    expect(within(row("from-run")).queryByText("test run")).not.toBeInTheDocument();
  });

  it("says so when the set is empty", () => {
    renderList([]);
    expect(screen.getByText("No eval cases yet.")).toBeInTheDocument();
    expect(screen.getByText("0 cases")).toBeInTheDocument();
  });

  it("moves focus to Keep when the confirmation opens, closes it on Escape and returns focus to Delete", () => {
    renderList([makeEvalCase()]);
    const del = screen.getByRole("button", { name: "Delete" });
    fireEvent.click(del);
    expect(screen.getByRole("button", { name: "Keep" })).toHaveFocus();
    fireEvent.keyDown(screen.getByRole("alertdialog"), { key: "Escape" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep" }));
    expect(screen.getByRole("button", { name: "Delete" })).toHaveFocus();
    expect(deleteAsync).not.toHaveBeenCalled();
  });
});
