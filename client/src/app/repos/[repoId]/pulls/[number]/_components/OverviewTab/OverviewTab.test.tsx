import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BriefView } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { makeBriefView, makePrBrief } from "@/test/fixtures/brief";
import { OverviewTab } from "./OverviewTab";

const h = vi.hoisted(() => ({ card: vi.fn(), view: undefined as unknown }));

vi.mock("../IntentCard", () => ({
  IntentCard: ({ footer }: { footer?: ReactNode }) => (
    <div data-testid="intent">
      {footer && <div data-testid="intent-footer">{footer}</div>}
    </div>
  ),
}));
vi.mock("../BlastRadiusCard", () => ({
  BlastRadiusCard: (props: unknown) => {
    h.card(props);
    return <div data-testid="blast" />;
  },
}));
vi.mock("@/lib/hooks/brief", () => ({
  useBrief: () => ({ data: h.view, isError: false }),
  useGenerateBrief: () => ({ mutate: vi.fn() }),
}));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: () => ({ data: [] }) }));
vi.mock("@/lib/hooks/pulls", () => ({ usePullDetail: () => ({ data: { files: [] } }) }));
vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: vi.fn(), set: vi.fn(), setMany: vi.fn() }) }));

function show(view: BriefView) {
  h.view = view;
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, brief }}>
      <OverviewTab prId="pr-1" repoId="r-1" repoFullName="acme/shop" headSha="abc" prBody="Body text" />
    </NextIntlClientProvider>,
  );
}

const follows = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

beforeEach(() => h.card.mockClear());
afterEach(cleanup);

describe("OverviewTab", () => {
  it("none: PR Brief label and Generate brief button, no risk areas or focus; cards keep rendering", () => {
    show(makeBriefView({ status: "none", brief: null }));
    expect(screen.getByText("PR Brief")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate brief" })).toBeInTheDocument();
    expect(screen.queryByText("Risk areas")).not.toBeInTheDocument();
    expect(screen.queryByText(brief.focus.title)).not.toBeInTheDocument();
    expect(screen.getByTestId("intent")).toBeInTheDocument();
    expect(screen.getByTestId("blast")).toBeInTheDocument();
  });

  it("ready: banner, then Intent with Risk areas under it beside Blast radius, then Review focus with the count, then missing lines and description", () => {
    show(makeBriefView({ brief: makePrBrief({ missing: ["intent", "blast"] }) }));
    const summary = screen.getByText("Adds a rate limiter to the pulls routes.");
    const intent = screen.getByTestId("intent");
    const risks = screen.getByText("Risk areas");
    const blast = screen.getByTestId("blast");
    const focus = screen.getByText(brief.focus.title);
    const missing = screen.getByText(brief.missing.intent);
    const description = screen.getByText("Body text");

    expect(screen.getByText("Limiter blocks bursts")).toBeInTheDocument();
    expect(screen.getByLabelText("1 item")).toBeInTheDocument();
    expect(screen.getByText("PR Brief")).toBeInTheDocument();
    expect(follows(screen.getByText("PR Brief"), summary)).toBe(true);
    expect(screen.getAllByText(brief.missing.blast)).toHaveLength(1);

    // The grid row has exactly two columns: Intent (Risk areas in its footer) and Blast radius.
    expect(screen.getByTestId("intent-footer")).toContainElement(risks);
    const row = intent.parentElement?.parentElement as HTMLElement;
    expect(row).toHaveStyle({ display: "grid" });
    expect(row.children).toHaveLength(2);
    expect(row.children[0]).toContainElement(intent);
    expect(row.children[1]).toContainElement(blast);
    // The right cell is the scroll container, focusable by keyboard.
    const cell = screen.getByRole("region", { name: brief.block.blast });
    expect(cell).toBe(row.children[1]);
    expect(cell).toHaveStyle({ overflowY: "auto" });
    expect(cell).toHaveAttribute("tabindex", "0");
    expect(cell).toContainElement(blast);
    // Review focus is a sibling after the row, not inside a column.
    expect(row.nextElementSibling).toBe(focus.closest("section"));
    expect(row).not.toContainElement(focus);
    expect(follows(summary, intent)).toBe(true);
    expect(follows(intent, risks)).toBe(true);
    expect(follows(intent, blast)).toBe(true);
    expect(follows(blast, focus)).toBe(true);
    expect(follows(focus, missing)).toBe(true);
    expect(follows(missing, description)).toBe(true);
    expect(h.card).toHaveBeenCalledWith({ prId: "pr-1", repoId: "r-1", repoFullName: "acme/shop", headSha: "abc" });
  });

  it("generating: summary, Risk areas and Review focus show aria-busy placeholders", () => {
    show(makeBriefView({ status: "generating" }));
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Risk areas").closest("section")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText(brief.focus.title).closest("section")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Limiter blocks bursts")).not.toBeInTheDocument();
  });

  it("brief renders while both cards are empty", () => {
    // The cards are mocked as empty boxes; the brief must not depend on them.
    show(makeBriefView({ brief: makePrBrief({ risks: [], review_focus: [], intent: null, blast_summary: null }) }));
    expect(screen.getByText("Adds a rate limiter to the pulls routes.")).toBeInTheDocument();
    expect(screen.getByText("No risk areas flagged.")).toBeInTheDocument();
    expect(screen.getByText("No focus items.")).toBeInTheDocument();
    expect(screen.getByLabelText("0 items")).toBeInTheDocument();
  });
});
