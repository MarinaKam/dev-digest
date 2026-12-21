import type { ReactElement } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { RunEvent, RunStatus, RunSummary, RunTrace } from "@devdigest/shared";
import { makeRun, makeRunTrace } from "@/test/fixtures/runs";
import messages from "../../../../messages/en/runs.json"; // apps/web/messages/en/runs.json

// Mock the trace hooks so the drawer renders without a query client / SSE.
const TRACE: RunTrace = makeRunTrace();

// Overridable per test: what the trace endpoint returns. Like the real query,
// a disabled trace query returns no data; every call records whether it was enabled.
let traceData: RunTrace | null = TRACE;
const traceEnabled: boolean[] = [];
const refetchTrace = vi.fn();
vi.mock("@/lib/hooks/trace", async () => {
  const { useReducer } = await import("react");
  return {
    useRunTrace: (_runId: string, enabled = true) => {
      const [, refresh] = useReducer((value: number) => value + 1, 0);
      traceEnabled.push(enabled);
      return { data: enabled ? traceData : undefined, isLoading: false, refetch: () => {
        refetchTrace();
        refresh();
      } };
    },
  };
});
// Overridable per test: the PR's run history (status and error of each run),
// and the run's SSE stream. Like the real hook, the events received stay after
// the stream closes; `running` is true only while a run id is subscribed.
let runsData: RunSummary[] | undefined;
let streamEvents: RunEvent[] = [];
let streamOpen = false;
const subscribed: string[][] = [];
const refreshRuns = vi.fn();
vi.mock("@/lib/hooks/reviews", () => ({
  useRunEvents: (runIds: string[]) => {
    subscribed.push(runIds);
    return { events: streamEvents, running: runIds.length > 0 && streamOpen };
  },
  usePrRuns: () => ({ data: runsData }),
  useRefreshPrRuns: () => refreshRuns,
}));

const RESTART_ERROR = "The API restarted while this run was in progress, so it could not finish.";
const run = (status: RunStatus, error: string | null = null): RunSummary =>
  makeRun({ run_id: "r1", status, error });

import { RunTraceDrawer } from "./RunTraceDrawer";

afterEach(() => {
  cleanup();
  traceData = TRACE;
  runsData = undefined;
  streamEvents = [];
  streamOpen = false;
  subscribed.length = 0;
  traceEnabled.length = 0;
  refreshRuns.mockClear();
  refetchTrace.mockReset();
});

function renderWithIntl(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
      <div data-theme="dark">{ui}</div>
    </NextIntlClientProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("offers an explicit read retry when a completed run has no trace yet", () => {
    runsData = [run("done")];
    traceData = null;
    refetchTrace.mockImplementationOnce(() => { traceData = TRACE; });
    renderWithIntl(<RunTraceDrawer runId="r1" prId="p1" onClose={() => {}} />);
    // Missing evidence is explicit, and raw output cannot be copied yet.
    expect(screen.getByText("No trace available yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy raw output/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Retry loading trace" }));
    // The read retry makes the stored trace visible and enables its output.
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Copy raw output/i })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Retry loading trace" })).not.toBeInTheDocument();
    // Missing trace evidence must not change the persisted outcome.
    expect(screen.getByText("completed")).toBeInTheDocument();
    fireEvent.click(screen.getByText("log"));
    // The recovered trace supplies the persisted log too.
    expect(screen.getByText("Citation grounding: 2/2 passed")).toBeInTheDocument();
  });

  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });
});

describe("Run Trace drawer — COST stat", () => {
  it("shows the COST tile between TOKENS and FINDINGS with the run cost", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    const tile = screen.getByText("COST").parentElement!;
    expect(tile).toHaveTextContent("$0.0123");
    expect(tile.previousElementSibling).toHaveTextContent("TOKENS");
    expect(tile.nextElementSibling).toHaveTextContent("FINDINGS");
  });

  it("shows an em dash when the trace has no cost (failed, running or pre-feature run)", () => {
    traceData = makeRunTrace({ stats: { ...TRACE.stats, cost_usd: null } });
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("COST").parentElement).toHaveTextContent("—");
    expect(screen.queryByText(/\$0/)).not.toBeInTheDocument();
  });

  it("shows $0.00 for a free run, not an em dash", () => {
    traceData = makeRunTrace({ stats: { ...TRACE.stats, cost_usd: 0 } });
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("$0.00")).toBeInTheDocument();
  });
});

describe("Run Trace drawer — skills block", () => {
  const open = () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Prompt assembly"));
  };

  it("labels the skills block with tokens and name@version", () => {
    traceData = makeRunTrace({
      prompt_assembly: {
        ...TRACE.prompt_assembly,
        skills_tokens: 1200,
        skills_used: [
          { name: "api-contract", version: 1 },
          { name: "edge-case-coverage", version: 3 },
        ],
      },
    });
    open();
    expect(screen.getByText("Skills (dynamic) · 1200 tokens · api-contract@v1, edge-case-coverage@v3")).toBeInTheDocument();
  });

  it("shows no skills block when the trace has no skills", () => {
    traceData = makeRunTrace({ prompt_assembly: { ...TRACE.prompt_assembly, skills: null } });
    open();
    expect(screen.queryByText("Skills", { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText(/^Skills \(dynamic\)/)).not.toBeInTheDocument();
  });

  it("lists the loaded skills in Configuration, as in the design", () => {
    traceData = makeRunTrace({
      prompt_assembly: {
        ...TRACE.prompt_assembly,
        skills_used: [
          { name: "api-contract", version: 1 },
          { name: "edge-case-coverage", version: 3 },
        ],
      },
    });
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Skills loaded")).toBeInTheDocument();
    expect(screen.getByText("api-contract@v1")).toBeInTheDocument();
    expect(screen.getByText("edge-case-coverage@v3")).toBeInTheDocument();
  });

  it("says none in Configuration when no skill was loaded", () => {
    traceData = makeRunTrace({ prompt_assembly: { ...TRACE.prompt_assembly, skills: null, skills_used: null } });
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    const row = screen.getByText("Skills loaded").parentElement;
    expect(row?.textContent).toContain("none");
  });
});

describe("Run Trace drawer — run status", () => {
  const open = () =>
    renderWithIntl(<RunTraceDrawer runId="r1" prId="p1" agentName="Security" prNumber={4} onClose={() => {}} />);

  it("shows a failed run as failed, with its error instead of a missing trace", () => {
    runsData = [run("failed", RESTART_ERROR)];
    traceData = null;
    open();
    expect(screen.getByText("PR #4 · failed")).toBeInTheDocument();
    expect(screen.queryByText(/completed/)).not.toBeInTheDocument();
    expect(screen.getByText(RESTART_ERROR)).toBeInTheDocument();
    expect(screen.queryByText("No trace available yet.")).not.toBeInTheDocument();
  });

  it("shows a cancelled run as cancelled", () => {
    runsData = [run("cancelled", "Cancelled by user")];
    open();
    expect(screen.getByText("PR #4 · cancelled")).toBeInTheDocument();
  });

  it("shows a run the row still has as running as running", () => {
    runsData = [run("running", "stale note")];
    open();
    expect(screen.getByText("PR #4 · running")).toBeInTheDocument();
  });

  it("shows a run without a status as unavailable", () => {
    runsData = [makeRun({ run_id: "r1", status: null })];
    open();
    expect(screen.getByText("PR #4 · unavailable")).toBeInTheDocument();
  });

  it("shows a done run as completed", () => {
    runsData = [run("done")];
    open();
    expect(screen.getByText("PR #4 · completed")).toBeInTheDocument();
  });

  it("keeps the trace of a failed run that wrote one", () => {
    runsData = [run("failed", "Model timed out")];
    open();
    expect(screen.getByText("PR #4 · failed")).toBeInTheDocument();
    expect(screen.getByText("Configuration")).toBeInTheDocument();
  });
});

describe("Run Trace drawer — a run still in progress", () => {
  const LIVE_LINE = "Reviewing src/config.ts";
  const event = (seq: number, msg: string): RunEvent => ({ runId: "r1", seq, kind: "info", msg, t: `00.${seq}0` });
  const drawer = () => (
    <RunTraceDrawer runId="r1" prId="p1" agentName="Security" prNumber={4} onClose={() => {}} />
  );

  it("opens on the Log tab with the streamed lines and does not request the trace", () => {
    runsData = [run("running")];
    streamOpen = true;
    streamEvents = [event(1, "Starting review with agent Security"), event(2, LIVE_LINE)];
    renderWithIntl(drawer());
    expect(screen.getByText("PR #4 · running")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText(LIVE_LINE)).toBeInTheDocument();
    expect(subscribed).toContainEqual(["r1"]);
    expect(traceEnabled).not.toContain(true);
  });

  it("says the trace is written at the end on the Trace tab while the run is live", () => {
    runsData = [run("running")];
    streamOpen = true;
    renderWithIntl(drawer());
    fireEvent.click(screen.getByText("trace"));
    expect(screen.getByText(/Trace is written when the run completes/)).toBeInTheDocument();
    expect(screen.queryByText("No trace available yet.")).not.toBeInTheDocument();
  });

  it("refreshes the run history when the stream ends, then shows the persisted log", () => {
    runsData = [run("running")];
    streamOpen = true;
    streamEvents = [event(1, LIVE_LINE)];
    const view = renderWithIntl(drawer());

    // The stream closes; the run row still says running until the history is re-read.
    streamOpen = false;
    view.rerender(
      <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
        <div data-theme="dark">{drawer()}</div>
      </NextIntlClientProvider>,
    );
    expect(refreshRuns).toHaveBeenCalledTimes(1);
    // Until the trace is there, the streamed lines stay on screen.
    expect(screen.getByText(LIVE_LINE)).toBeInTheDocument();

    // The re-read history says done: the trace is requested and its log replaces the stream.
    runsData = [run("done")];
    view.rerender(
      <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
        <div data-theme="dark">{drawer()}</div>
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("PR #4 · completed")).toBeInTheDocument();
    expect(traceEnabled.at(-1)).toBe(true);
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
    expect(screen.getByText("Citation grounding: 2/2 passed")).toBeInTheDocument();
    expect(screen.queryByText(LIVE_LINE)).not.toBeInTheDocument();
  });

  it("does not subscribe to the stream for a finished run and opens on the Trace tab", () => {
    runsData = [run("done")];
    renderWithIntl(drawer());
    expect(subscribed.every((ids) => ids.length === 0)).toBe(true);
    expect(traceEnabled).toContain(true);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    fireEvent.click(screen.getByText("log"));
    expect(screen.getByText("Citation grounding: 2/2 passed")).toBeInTheDocument();
    expect(refreshRuns).not.toHaveBeenCalled();
  });

  it("never refreshes the run history for a drawer opened on a finished run, across re-renders", () => {
    runsData = [run("done")];
    // A stream would report itself open if the drawer subscribed; then it closes.
    streamOpen = true;
    const view = renderWithIntl(drawer());
    for (const open of [true, false, false]) {
      streamOpen = open;
      view.rerender(
        <NextIntlClientProvider locale="en" messages={{ runs: messages }}>
          <div data-theme="dark">{drawer()}</div>
        </NextIntlClientProvider>,
      );
    }
    expect(screen.getByText("PR #4 · completed")).toBeInTheDocument();
    expect(subscribed.every((ids) => ids.length === 0)).toBe(true);
    expect(refreshRuns).not.toHaveBeenCalled();
  });
});
