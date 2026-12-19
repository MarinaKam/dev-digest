import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import messages from "../../../../messages/en/evalCase.json";
import evalMessages from "../../../../messages/en/eval.json";
import { ApiError } from "@/lib/api";
import { makeEvalCase, makeEvalCaseDraft, EVAL_AGENT_ID } from "@/test/fixtures/evals";

const createAsync = vi.hoisted(() => vi.fn());
const updateAsync = vi.hoisted(() => vi.fn());

vi.mock("@/lib/hooks/evals", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/evals")>()),
  useCreateEvalCase: () => ({ mutateAsync: createAsync, isPending: false }),
  useUpdateEvalCase: () => ({ mutateAsync: updateAsync, isPending: false }),
}));

import { CaseEditorModal, type CaseEditorModalProps } from "./CaseEditorModal";
import { LIMITS, diffFiles } from "../case-form";

const onClose = vi.fn();
const DIFF = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1 +1,2 @@\n+x\ndiff --git a/src/b.ts b/src/b.ts\n+++ b/src/b.ts\n";

beforeEach(() => {
  createAsync.mockReset().mockResolvedValue({});
  updateAsync.mockReset().mockResolvedValue({});
  onClose.mockReset();
});
afterEach(cleanup);

type OpenProps = CaseEditorModalProps extends infer P ? (P extends unknown ? Omit<P, "onClose"> : never) : never;

function renderModal(props: OpenProps) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ evalCase: messages, eval: evalMessages }}>
        <CaseEditorModal {...(props as CaseEditorModalProps)} onClose={onClose} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const field = (label: string) => screen.getByLabelText(label);
const type = (label: string, value: string) => fireEvent.change(field(label), { target: { value } });
const save = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));

function draftOf(type: "must_find" | "must_not_flag") {
  const draft = makeEvalCaseDraft();
  const expectation = { ...draft.case.expectation, type };
  return { ...draft, case: { ...draft.case, input_meta: { ...draft.case.input_meta, head_sha: "abcdef1234567" }, expectation } };
}

describe("CaseEditorModal", () => {
  it("previews a must_find draft with the short commit and saves it only on request", async () => {
    renderModal({ mode: "draft", draft: draftOf("must_find") });
    expect(screen.getByText(/must report a finding in src\/auth.ts, lines 10-14/)).toBeInTheDocument();
    expect(screen.getByText(/commit abcdef1/)).toBeInTheDocument();
    expect(screen.getByText(/may come from an older commit/)).toBeInTheDocument();
    expect(screen.getByText("Severity CRITICAL")).toBeInTheDocument();
    expect(screen.getByText("Category security")).toBeInTheDocument();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(createAsync).not.toHaveBeenCalled();

    save("Save case");
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    expect(createAsync).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "SQL injection in login",
        expectation: expect.objectContaining({ type: "must_find", file: "src/auth.ts", start_line: 10, end_line: 14 }),
      }),
    );
  });

  it("asks a must_not_flag draft for a confirmation next to the dismissal note", async () => {
    renderModal({ mode: "draft", draft: draftOf("must_not_flag") });
    expect(screen.getByRole("note")).toHaveTextContent("A dismissal does not always mean there is no problem");
    expect(screen.queryByRole("button", { name: "Save case" })).not.toBeInTheDocument();
    save("Confirm: the agent must stay silent here");
    await waitFor(() => expect(createAsync).toHaveBeenCalledTimes(1));
    expect(createAsync.mock.calls[0]?.[0].expectation.type).toBe("must_not_flag");
  });

  it("creates a case from a pasted diff: files of the diff, whole file only for must_not_flag", async () => {
    renderModal({ mode: "create", agentId: EVAL_AGENT_ID });
    expect(screen.queryByLabelText("Whole file")).not.toBeInTheDocument();
    type("Name", "no-flag");
    type("Pull request diff (unified)", DIFF);
    expect(screen.getByRole("option", { name: "src/a.ts" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "src/b.ts" })).toBeInTheDocument();
    type("File", "src/b.ts");
    type("Expectation", "must_not_flag");
    fireEvent.click(screen.getByLabelText("Whole file"));
    expect(screen.queryByLabelText("First line")).not.toBeInTheDocument();
    expect(screen.getByText(/must not report a finding in the whole file src\/b.ts/)).toBeInTheDocument();
    save("Create case");
    await waitFor(() => expect(createAsync).toHaveBeenCalledTimes(1));
    expect(createAsync.mock.calls[0]?.[0].expectation).toMatchObject({ file: "src/b.ts", start_line: null, end_line: null });
  });

  it("edits a saved case and sends the update with its id", async () => {
    const evalCase = makeEvalCase({ input_diff: DIFF, expectation: { type: "must_find", file: "src/a.ts", start_line: 1, end_line: 2 } });
    renderModal({ mode: "edit", evalCase });
    expect(field("Name")).toHaveValue("SQL injection in login");
    expect(field("File")).toHaveValue("src/a.ts");
    type("Name", "renamed");
    save("Save changes");
    await waitFor(() => expect(updateAsync).toHaveBeenCalledTimes(1));
    expect(updateAsync.mock.calls[0]?.[0]).toMatchObject({ id: evalCase.id, input: { name: "renamed" } });
    expect(createAsync).not.toHaveBeenCalled();
  });

  it("shows each refusal at its field and sends nothing when a limit is broken", async () => {
    renderModal({ mode: "create", agentId: EVAL_AGENT_ID });
    save("Create case");
    expect(field("Name")).toHaveAccessibleDescription("This field is required.");
    expect(field("File")).toHaveAccessibleDescription("This field is required.");
    expect(field("First line")).toHaveAccessibleDescription("Enter a whole number above 0.");
    type("Name", "x".repeat(81));
    type("Notes", "n".repeat(2001));
    save("Create case");
    expect(field("Name")).toHaveAccessibleDescription("At most 80 characters.");
    expect(field("Notes")).toHaveAccessibleDescription("At most 2000 characters.");
    expect(createAsync).not.toHaveBeenCalled();

    type("Name", "ok");
    type("Notes", "");
    type("Pull request diff (unified)", DIFF);
    type("File", "src/a.ts");
    type("First line", "1");
    type("Last line", "2");
    for (const [error, expected, label] of [
      [new ApiError("Diff cannot be parsed", 422, "eval_case_invalid", { field: "input_diff" }), "Diff cannot be parsed", "Pull request diff (unified)"],
      [new ApiError("Not in the diff", 422, "eval_case_invalid", { field: "expectation.file" }), "Not in the diff", "File"],
      [new ApiError("No new line", 422, "eval_case_invalid", { field: "end_line" }), "No new line", "First line"],
      [new ApiError("taken", 409, "eval_case_name_taken"), "This agent already has a case with that name.", "Name"],
    ] as const) {
      createAsync.mockRejectedValueOnce(error);
      save("Create case");
      expect(await screen.findByText(expected)).toBeInTheDocument();
      expect(field(label)).toHaveAccessibleDescription(expected);
    }
    createAsync.mockRejectedValueOnce(new ApiError("boom", 500));
    save("Create case");
    expect(await screen.findByRole("alert")).toHaveTextContent("boom");
    expect(onClose).not.toHaveBeenCalled();
  });

  it("shows one error at the diff, none at the file, when the pasted text names no file", () => {
    renderModal({ mode: "create", agentId: EVAL_AGENT_ID });
    type("Name", "case");
    type("Pull request diff (unified)", "just some text, not a diff");
    type("First line", "1");
    type("Last line", "2");
    save("Create case");
    expect(field("Pull request diff (unified)")).toHaveAccessibleDescription(/No file found in this text/);
    expect(field("File")).not.toHaveAttribute("aria-invalid", "true");
    expect(screen.queryByText("This field is required.")).not.toBeInTheDocument();
    expect(createAsync).not.toHaveBeenCalled();
  });

  it("keeps a key pressed in the dialog away from window shortcuts", () => {
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    renderModal({ mode: "draft", draft: draftOf("must_find") });
    fireEvent.keyDown(field("Expectation"), { key: "a" });
    fireEvent.keyDown(screen.getByRole("button", { name: "Cancel" }), { key: "d" });
    window.removeEventListener("keydown", onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });

  it("reads the files of ordinary diffs, paths with spaces included", () => {
    expect(diffFiles(DIFF)).toEqual(["src/a.ts", "src/b.ts"]);
    expect(diffFiles("diff --git a/my dir/a b.ts b/my dir/a b.ts\n+++ b/my dir/a b.ts\n")).toEqual(["my dir/a b.ts"]);
    expect(diffFiles("--- a/x.ts\n+++ b/x.ts\n")).toEqual(["x.ts"]);
    expect(diffFiles("not a diff")).toEqual([]);
  });

  it("parses a hostile line of repeated ' b/' without backtracking, and skips a text over the limit", () => {
    const hostile = `diff --git a/${" b/".repeat(66_000)}\u2028`;
    const started = performance.now();
    diffFiles(hostile);
    diffFiles(`${hostile}\n${"x".repeat(LIMITS.input_diff)}`);
    expect(performance.now() - started).toBeLessThan(200);
    expect(diffFiles("x".repeat(LIMITS.input_diff + 1))).toEqual([]);
  });
});
