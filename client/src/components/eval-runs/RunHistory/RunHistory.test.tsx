import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { makeEvalRun } from "@/test/fixtures/evals";
import messages from "../../../../messages/en/eval.json";
import { RunHistory } from "./RunHistory";

afterEach(cleanup);

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const at = (day: number) => `2026-12-0${day}T10:00:00.000Z`;

function renderHistory(runs = [] as ReturnType<typeof makeEvalRun>[]) {
  const onOpen = vi.fn();
  const onCompare = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <RunHistory runs={runs} onOpen={onOpen} onCompare={onCompare} />
    </NextIntlClientProvider>,
  );
  return { onOpen, onCompare };
}

const rowOf = (text: RegExp | string) => screen.getByText(text).closest("tr") as HTMLElement;
const compare = () => screen.getByRole("button", { name: "Compare" });

describe("RunHistory", () => {
  it("shows every AC-38 field of a done run", () => {
    renderHistory([makeEvalRun({ id: ID(1), trials: 3, agent_version: 2, dataset_version: 4, invalid_citations: 1, cases_passed: 2, cases_total: 5 })]);
    const row = within(screen.getAllByRole("row")[1] as HTMLElement);
    for (const text of ["10 Dec 2026, 10:00 UTC", "Done", "gpt-4.1", "v2", "v4", "3", "80%", "75%", "100%", "1", "2 / 5", "$0.012"]) {
      expect(row.getByText(text)).toBeInTheDocument();
    }
  });

  it("lists newest first", () => {
    renderHistory([makeEvalRun({ id: ID(1), started_at: at(1) }), makeEvalRun({ id: ID(2), started_at: at(3) })]);
    const rows = screen.getAllByRole("row");
    expect(rows[1]).toHaveTextContent("3 Dec 2026");
    expect(rows[2]).toHaveTextContent("1 Dec 2026");
  });

  it("shows progress of a running run and no metrics or checkbox", () => {
    renderHistory([makeEvalRun({ status: "running", trials_finished: 12, trials_total: 30, recall: null, cost_usd: null })]);
    const row = within(screen.getAllByRole("row")[1] as HTMLElement);
    expect(row.getByText("12 / 30")).toBeInTheDocument();
    expect(row.getByText("Running")).toBeInTheDocument();
    expect(row.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(row.getAllByText("—").length).toBeGreaterThanOrEqual(5);
  });

  it("shows the error of a failed run and dashes for every metric", () => {
    renderHistory([makeEvalRun({ status: "failed", error: "provider unreachable", recall: 0.5, cases_passed: 0 })]);
    expect(screen.getByText("provider unreachable")).toBeInTheDocument();
    expect(screen.queryByText("50%")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("shows n/a for a null metric of a partial run and marks cost", () => {
    renderHistory([makeEvalRun({ status: "partial", recall: null, cost_usd: 0.05, cost_complete: false })]);
    const row = within(screen.getAllByRole("row")[1] as HTMLElement);
    expect(row.getByText("n/a")).toBeInTheDocument();
    expect(row.getByText("$0.050 incomplete")).toBeInTheDocument();
    expect(row.getByRole("checkbox")).toBeInTheDocument();
  });

  it("shows the word unknown, not $0.00, for an unknown cost", () => {
    renderHistory([makeEvalRun({ cost_usd: null, cost_complete: false })]);
    expect(screen.getByText("unknown")).toBeInTheDocument();
    expect(screen.queryByText("$0.00")).not.toBeInTheDocument();
  });

  it("opens a run", () => {
    const { onOpen } = renderHistory([makeEvalRun({ id: ID(1) })]);
    fireEvent.click(screen.getByRole("button", { name: /Open run started/ }));
    expect(onOpen).toHaveBeenCalledWith(ID(1));
  });

  it("enables Compare with exactly two, older first, and a third replaces the oldest selection", () => {
    const runs = [
      makeEvalRun({ id: ID(1), started_at: at(1) }),
      makeEvalRun({ id: ID(2), started_at: at(2) }),
      makeEvalRun({ id: ID(3), started_at: at(3) }),
    ];
    const { onCompare } = renderHistory(runs);
    const box = (day: number) => within(rowOf(new RegExp(`${day} Dec 2026`))).getByRole("checkbox");
    expect(compare()).toBeDisabled();
    fireEvent.click(box(3));
    expect(compare()).toBeDisabled();
    fireEvent.click(box(1));
    expect(compare()).toBeEnabled();
    fireEvent.click(box(2));
    expect(box(3)).not.toBeChecked();
    expect(box(1)).toBeChecked();
    expect(box(2)).toBeChecked();
    fireEvent.click(compare());
    expect(onCompare).toHaveBeenCalledWith(ID(1), ID(2));
  });
});
