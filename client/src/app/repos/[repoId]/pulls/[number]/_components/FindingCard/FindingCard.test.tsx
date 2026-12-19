import type { ReactElement } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import evalCaseMessages from "../../../../../../../../messages/en/evalCase.json";
import { ApiError } from "@/lib/api";
import { makeEvalCaseDraft } from "@/test/fixtures/evals";

const draftQuery = vi.hoisted(() => vi.fn());
vi.mock("@/lib/hooks/evals", () => ({
  useEvalCaseDraft: draftQuery,
  useCreateEvalCase: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateEvalCase: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useStartEvalCaseTrial: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useEvalCaseTrial: () => ({ data: undefined, isError: false, error: null }),
}));

import { FindingCard } from "./FindingCard";

afterEach(cleanup);

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, evalCase: evalCaseMessages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard: Turn into eval case", () => {
  const open = (f: FindingRecord) => {
    renderWithIntl(<FindingCard f={f} defaultExpanded onAction={() => {}} />);
    return screen.getByRole("button", { name: "Turn into eval case" });
  };
  const failWith = (error: Error) => draftQuery.mockReturnValue({ data: undefined, isError: true, error });

  it("is disabled with the hint as its description while the finding is undecided", () => {
    const button = open(FINDING);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription("Accept or dismiss this finding first.");
    expect(button.parentElement).toHaveAttribute("title", "Accept or dismiss this finding first.");
    const hint = screen.getByText("Accept or dismiss this finding first.");
    expect(hint).not.toHaveStyle({ display: "none" });
    expect(button.parentElement).toHaveStyle({ position: "relative" });
    expect(hint).toHaveAttribute("id", button.getAttribute("aria-describedby"));
    fireEvent.click(button);
    expect(draftQuery).not.toHaveBeenCalled();
  });

  it("opens the draft preview for an accepted and for a dismissed finding", () => {
    draftQuery.mockReturnValue({ data: makeEvalCaseDraft(), isError: false, error: null });
    for (const decided of [{ accepted_at: "2026-01-01T00:00:00Z" }, { dismissed_at: "2026-01-01T00:00:00Z" }]) {
      const button = open({ ...FINDING, ...decided });
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute("aria-describedby");
      expect(button.parentElement).not.toHaveAttribute("title");
      fireEvent.click(button);
      expect(draftQuery).toHaveBeenLastCalledWith("f1");
      expect(screen.getByRole("button", { name: /^Save/ })).toBeInTheDocument();
      cleanup();
    }
  });

  const expectDialogOutsideCardAndIsolated = (data: ReturnType<typeof makeEvalCaseDraft> | undefined) => {
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    try {
      draftQuery.mockReturnValue({ data, isError: false, error: null });
      const { container } = renderWithIntl(
        <FindingCard f={{ ...FINDING, accepted_at: "2026-01-01T00:00:00Z" }} defaultExpanded onAction={() => {}} />,
      );
      const card = container.querySelector("[data-finding-id]") as HTMLElement;
      fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
      const dialog = screen.getByRole("dialog");
      expect(card).not.toContainElement(dialog);
      expect(document.body).toContainElement(dialog);
      fireEvent.click(dialog);
      fireEvent.keyDown(dialog, { key: "a" });
      expect(screen.getByText("Move the key to an environment variable.")).toBeInTheDocument();
      expect(onWindowKey).not.toHaveBeenCalled();
      return dialog;
    } finally {
      window.removeEventListener("keydown", onWindowKey);
    }
  };

  it("mounts the loaded dialog outside the card, and its clicks and keys do not reach the card or the window", () => {
    const dialog = expectDialogOutsideCardAndIsolated(makeEvalCaseDraft());
    expect(within(dialog).queryByText("Loading the draft…")).not.toBeInTheDocument();
  });

  it("mounts the loading dialog outside the card, shows the loading text, and keeps its clicks and keys from the card and the window", () => {
    const dialog = expectDialogOutsideCardAndIsolated(undefined);
    expect(within(dialog).getByText("Loading the draft…")).toBeInTheDocument();
  });

  it("says why no case can be made for the 409 states and offers no save", () => {
    const onWindowKey = vi.fn();
    window.addEventListener("keydown", onWindowKey);
    const cases = [
      ["finding_without_agent", /no agent/],
      ["finding_not_in_diff", /not in the current diff/],
      ["boom", /could not be loaded/],
    ] as const;
    for (const [code, text] of cases) {
      failWith(new ApiError("server text", code === "boom" ? 500 : 409, code));
      fireEvent.click(open({ ...FINDING, accepted_at: "2026-01-01T00:00:00Z" }));
      expect(screen.getByRole("alert")).toHaveTextContent(text);
      expect(screen.queryByText("server text")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^Save/ })).not.toBeInTheDocument();
      const close = screen.getAllByRole("button", { name: "Close" }).at(-1) as HTMLElement;
      fireEvent.keyDown(close, { key: "a" });
      fireEvent.click(close);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      cleanup();
    }
    window.removeEventListener("keydown", onWindowKey);
    expect(onWindowKey).not.toHaveBeenCalled();
  });
});
