import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { PrDetailView } from "./PrDetailView";

const h = vi.hoisted(() => ({ tab: "overview" }));

vi.mock("./hooks/usePrDetail", () => ({
  usePrDetail: () => ({
    repoId: "r-1",
    number: 7,
    pr: { number: 7, head_sha: "abc", body: null, status: "open", commits: [], files: [] },
    prId: "pr-1",
    repoFullName: "acme/shop",
    tab: h.tab,
    traceRunId: null,
    tracedReview: null,
    repoNotFound: false,
    loading: false,
    loadFailed: false,
    findingsCount: 0,
    liveRunIds: [],
  }),
}));
vi.mock("@/components/app-shell", () => ({ AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div> }));
vi.mock("../PrDetailHeader", () => ({ PrDetailHeader: () => <div /> }));
vi.mock("../OverviewTab", () => ({ OverviewTab: () => <div data-testid="body-content" /> }));
vi.mock("../FindingsTab", () => ({ FindingsTab: () => <div data-testid="body-content" /> }));
vi.mock("../DiffTab", () => ({ DiffTab: () => <div data-testid="body-content" /> }));
vi.mock("@/components/run-trace/RunTraceDrawer", () => ({ RunTraceDrawer: () => null }));

function body() {
  render(
    <NextIntlClientProvider locale="en" messages={{ prReview }}>
      <PrDetailView />
    </NextIntlClientProvider>,
  );
  return screen.getByTestId("body-content").parentElement as HTMLElement;
}

afterEach(cleanup);

describe("PrDetailView body width", () => {
  it.each(["overview", "findings", "diff"])("%s body has no max-width cap and keeps the 32px side padding", (tab) => {
    h.tab = tab;
    const el = body();
    expect(el.style.maxWidth).toBe("");
    expect(el.style.paddingLeft).toBe("32px");
    expect(el.style.paddingRight).toBe("32px");
  });
});
