import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../messages/en/evalCase.json";
import evalMessages from "../../../../messages/en/eval.json";
import { ApiError } from "@/lib/api";
import { EVAL_POLL_MS } from "@/lib/hooks/evals";
import {
  EVAL_AGENT_ID,
  EVAL_TRIAL_ID,
  makeEvalCase,
  makeEvalCaseDraft,
  makeEvalCaseTrial,
  makeEvalTrialResult,
} from "@/test/fixtures/evals";
import { makeFinding } from "@/test/fixtures/smart-diff";

const apiMock = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), api: apiMock }));

import { CaseEditorModal, type CaseEditorModalProps } from "./CaseEditorModal";

const onClose = vi.fn();
const TRIALS = `/agents/${EVAL_AGENT_ID}/eval-case-trials`;
const CASES = `/agents/${EVAL_AGENT_ID}/eval-cases`;
const running = makeEvalCaseTrial({ status: "running", result: null });
const finished = (result = makeEvalTrialResult()) => makeEvalCaseTrial({ result });

type OpenProps = CaseEditorModalProps extends infer P ? (P extends unknown ? Omit<P, "onClose"> : never) : never;

function renderModal(props: OpenProps = { mode: "draft", draft: makeEvalCaseDraft() }) {
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ evalCase: messages, eval: evalMessages }}>
        <CaseEditorModal {...(props as CaseEditorModalProps)} onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const edit = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const savedBody = (path = CASES) => apiMock.post.mock.calls.find(([p]) => p === path)?.[1];

beforeEach(() => {
  apiMock.post.mockReset().mockImplementation((path: string) => Promise.resolve(path === TRIALS ? running : {}));
  apiMock.get.mockReset().mockResolvedValue(finished());
  apiMock.put.mockReset().mockResolvedValue({});
  onClose.mockReset();
});
afterEach(cleanup);

describe("CaseEditorModal: Run case", () => {
  it("says before the press what it does, and orders the buttons Cancel, Run case, Save", () => {
    renderModal();
    expect(screen.getByText(/sends this case to the agent's model, makes at least one model call, and saves nothing/)).toBeInTheDocument();
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    const at = (n: string) => names.findIndex((x) => x?.includes(n));
    expect(at("Cancel")).toBeLessThan(at("Run case"));
    expect(at("Run case")).toBeLessThan(at("Save case"));
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("tests the draft with its own case body and the agent of the draft, and stores nothing", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    expect(apiMock.post).toHaveBeenCalledTimes(1);
    expect(apiMock.post).toHaveBeenCalledWith(TRIALS, expect.objectContaining({ name: "SQL injection in login" }));
    expect(apiMock.put).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("uses the owner of a saved case as the agent in edit mode", async () => {
    renderModal({ mode: "edit", evalCase: makeEvalCase() });
    press("Run case");
    await waitFor(() => expect(apiMock.post).toHaveBeenCalledWith(TRIALS, expect.anything()));
  });

  it("runs, then a save sends the trial id (create) and closes", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    expect(screen.getByRole("status")).toHaveTextContent("Saving now stores this result with the case.");
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).toMatchObject({ trial_id: EVAL_TRIAL_ID });
  });

  it("sends the trial id with an update of a saved case", async () => {
    renderModal({ mode: "edit", evalCase: makeEvalCase() });
    press("Run case");
    await screen.findByText("Passed");
    press("Save changes");
    await waitFor(() => expect(apiMock.put).toHaveBeenCalled());
    expect(apiMock.put.mock.calls[0]?.[1]).toMatchObject({ trial_id: EVAL_TRIAL_ID });
  });

  it("keeps the finished result when a second test run is refused", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    apiMock.post.mockImplementation((path: string) =>
      path === TRIALS ? Promise.reject(new ApiError("busy", 409, "eval_trial_busy")) : Promise.resolve({}),
    );
    press("Run case");
    expect(await screen.findByRole("alert")).toHaveTextContent("already in progress");
    expect(screen.getByText("Passed")).toBeInTheDocument();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).toMatchObject({ trial_id: EVAL_TRIAL_ID });
  });

  it("does not save silently when the server no longer holds the result; the next save stores the case without it", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    apiMock.get.mockRejectedValue(new ApiError("not found", 404, "not_found"));
    press("Save case");
    expect(await screen.findByText(/This test run is gone/)).toBeInTheDocument();
    expect(savedBody()).toBeUndefined();
    expect(onClose).not.toHaveBeenCalled();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });

  it("sends no trial id without a run", async () => {
    renderModal();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });

  it("sends no trial id when saved during a run, and says what a save stores", async () => {
    apiMock.get.mockResolvedValue(running);
    renderModal();
    press("Run case");
    const status = await screen.findByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("A save now stores the case without its result."));
    expect(screen.getByRole("button", { name: "Running…" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeEnabled();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });

  it.each([
    ["the diff", "Pull request diff (unified)", "diff --git a/src/auth.ts b/src/auth.ts\n+changed\n"],
    ["the title", "Pull request title", "Another title"],
    ["the description", "Pull request description", "Another body"],
    ["the first line", "First line", "11"],
    ["the last line", "Last line", "20"],
  ])("sends no trial id and says so when %s changed after the run", async (_n, label, value) => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    edit(label, value);
    expect(screen.getByRole("status")).toHaveTextContent("belongs to the earlier content of the case and will not be saved");
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });

  it("sends no trial id when the expectation type changed after the run", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    edit("Expectation", "must_not_flag");
    press("Confirm: the agent must stay silent here");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });

  it("keeps the result after an edit of the name or the notes only", async () => {
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    edit("Name", "renamed");
    edit("Notes", "a note");
    expect(screen.getByRole("status")).not.toHaveTextContent("earlier content");
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).toMatchObject({ name: "renamed", trial_id: EVAL_TRIAL_ID });
  });

  it("sends the trial id again once a changed case is run again, and the new run replaces the result", async () => {
    const second = makeEvalCaseTrial({ id: "5c2e3d4f-7a8b-4f9c-8d1e-2b3c4d5e6f70", result: makeEvalTrialResult({ pass: false }) });
    apiMock.post.mockImplementationOnce(() => Promise.resolve(running));
    apiMock.get.mockResolvedValueOnce(finished());
    renderModal();
    press("Run case");
    await screen.findByText("Passed");
    edit("Pull request title", "Another title");
    apiMock.post.mockImplementationOnce(() => Promise.resolve({ ...second, status: "running", result: null }));
    apiMock.get.mockResolvedValue(second);
    press("Run case");
    await screen.findByText("Failed");
    expect(screen.queryByText("Passed")).not.toBeInTheDocument();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).toMatchObject({ trial_id: second.id });
  });

});

describe("CaseEditorModal: refusals and results", () => {
  it("refuses an invalid case at its field without a model call, as a save does", async () => {
    renderModal({ mode: "create", agentId: EVAL_AGENT_ID });
    press("Run case");
    expect(screen.getByLabelText("Name")).toHaveAccessibleDescription("This field is required.");
    expect(apiMock.post).not.toHaveBeenCalled();
  });

  it("shows a server refusal of the test run at its field", async () => {
    apiMock.post.mockRejectedValueOnce(new ApiError("No new line", 422, "eval_case_invalid", { field: "end_line" }));
    renderModal();
    press("Run case");
    expect(await screen.findByText("No new line")).toBeInTheDocument();
    expect(screen.getByLabelText("First line")).toHaveAccessibleDescription("No new line");
    expect(screen.getByRole("button", { name: "Run case" })).toBeEnabled();
  });

  it.each([
    ["eval_trial_busy", 409, "A test run is already in progress. Wait for it to finish."],
    [undefined, 429, "Too many test runs were started. Wait a moment and try again."],
    [undefined, 500, "The test run could not be started."],
  ])("words a refused start (%s, %s) by the buttons", async (code, status, text) => {
    apiMock.post.mockRejectedValueOnce(new ApiError("raw", status, code));
    renderModal();
    press("Run case");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(status === 500 ? "raw" : text);
    if (status !== 500) expect(alert).not.toHaveTextContent("raw");
    expect(screen.getByRole("button", { name: "Run case" })).toBeEnabled();
  });

  it("shows a failed result with its kept and dropped findings", async () => {
    const result = makeEvalTrialResult({
      pass: false,
      kept: [{ finding: makeFinding({ id: "k1", title: "Kept one" }), label: "in_zone" }],
      dropped: [{ finding: makeFinding({ id: "d1", title: "Dropped one" }), reason: "line not in the diff" }],
    });
    apiMock.get.mockResolvedValue(finished(result));
    renderModal();
    press("Run case");
    const section = await screen.findByRole("region", { name: "Result of the test run" });
    expect(within(section).getByText("Failed")).toBeInTheDocument();
    expect(within(section).queryByText(/Trial 1/)).not.toBeInTheDocument();
    expect(within(section).getByText("Kept one")).toBeInTheDocument();
    expect(within(section).getByText("In zone")).toBeInTheDocument();
    expect(within(section).getByText("Dropped one")).toBeInTheDocument();
    expect(within(section).getByText("Dropped because: line not in the diff")).toBeInTheDocument();
  });

  it("shows an error result with its error", async () => {
    apiMock.get.mockResolvedValue(finished(makeEvalTrialResult({ status: "error", pass: null, error: "model timed out" })));
    renderModal();
    press("Run case");
    const section = await screen.findByRole("region", { name: "Result of the test run" });
    expect(within(section).getByText("Error")).toBeInTheDocument();
    expect(within(section).getByRole("alert")).toHaveTextContent("model timed out");
  });

  it("scrolls the result into view without moving the focus", async () => {
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    renderModal();
    press("Run case");
    const name = screen.getByLabelText("Name");
    name.focus();
    await screen.findByText("Passed");
    expect(scroll).toHaveBeenCalledTimes(1);
    expect(name).toHaveFocus();
    // biome-ignore lint/performance/noDelete: restore jsdom, which has no scrollIntoView
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  it("says a lost test run is gone and lets the user run again", async () => {
    apiMock.get.mockRejectedValueOnce(new ApiError("not found", 404, "not_found"));
    renderModal();
    press("Run case");
    expect(await screen.findByText(/This test run is gone/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Run case" })).toBeEnabled();
    expect(screen.queryByRole("region", { name: "Result of the test run" })).not.toBeInTheDocument();
    press("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(savedBody()).not.toHaveProperty("trial_id");
  });
});

describe("CaseEditorModal: polling", () => {
  const trialGets = () => apiMock.get.mock.calls.filter(([p]) => String(p).startsWith("/eval/case-trials/")).length;
  const tick = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("polls while the test run runs, stops when it has finished", async () => {
    apiMock.get.mockResolvedValueOnce(running).mockResolvedValueOnce(running).mockResolvedValue(finished());
    renderModal();
    press("Run case");
    await tick(0);
    expect(trialGets()).toBe(1);
    await tick(EVAL_POLL_MS + 10);
    expect(trialGets()).toBe(2);
    await tick(EVAL_POLL_MS + 10);
    expect(trialGets()).toBe(3);
    expect(screen.getByText("Passed")).toBeInTheDocument();
    await tick(EVAL_POLL_MS * 5);
    expect(trialGets()).toBe(3);
  });

  it("stops polling when the dialog closes", async () => {
    apiMock.get.mockResolvedValue(running);
    const view = renderModal();
    press("Run case");
    await tick(EVAL_POLL_MS + 10);
    const before = trialGets();
    expect(before).toBeGreaterThanOrEqual(2);
    view.unmount();
    await tick(EVAL_POLL_MS * 5);
    expect(trialGets()).toBe(before);
  });

  it("stops polling when the test run is lost", async () => {
    apiMock.get.mockResolvedValueOnce(running).mockRejectedValue(new ApiError("not found", 404));
    renderModal();
    press("Run case");
    await tick(EVAL_POLL_MS + 10);
    expect(screen.getByText(/This test run is gone/)).toBeInTheDocument();
    const before = trialGets();
    await tick(EVAL_POLL_MS * 5);
    expect(trialGets()).toBe(before);
  });
});
