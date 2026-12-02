import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { OverviewTab } from "./OverviewTab";

const h = vi.hoisted(() => ({ card: vi.fn() }));

vi.mock("../IntentCard", () => ({ IntentCard: () => <div data-testid="intent" /> }));
vi.mock("../BlastRadiusCard", () => ({
  BlastRadiusCard: (props: unknown) => {
    h.card(props);
    return <div data-testid="blast" />;
  },
}));

afterEach(cleanup);

describe("OverviewTab", () => {
  it("puts Intent then Blast radius in one grid row above the description and wires the card", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview }}>
        <OverviewTab prId="pr-1" repoId="r-1" repoFullName="acme/shop" headSha="abc" prBody="Body text" />
      </NextIntlClientProvider>,
    );
    const intent = screen.getByTestId("intent");
    const blast = screen.getByTestId("blast");
    expect(intent.parentElement).toBe(blast.parentElement);
    expect(intent.parentElement).toHaveStyle({ display: "grid" });
    expect(intent.compareDocumentPosition(blast) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    const description = screen.getByText("Body text");
    expect(blast.compareDocumentPosition(description) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(h.card).toHaveBeenCalledWith({ prId: "pr-1", repoId: "r-1", repoFullName: "acme/shop", headSha: "abc" });
  });
});
