import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BriefView, ReviewRecord } from "@devdigest/shared";
import brief from "../../../../../../../../messages/en/brief.json";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { BRIEF_HEAD_SHA, makeBriefView, makePrBrief } from "@/test/fixtures/brief";
import { makeFinding, makeReview } from "@/test/fixtures/smart-diff";
import { ApiError } from "@/lib/api";
import { BriefBanner } from "./BriefBanner";

const h = vi.hoisted(() => ({
  view: undefined as unknown,
  isError: false,
  reviews: [] as unknown[],
  mutate: vi.fn(),
  error: null as unknown,
}));

vi.mock("@/lib/hooks/brief", () => ({
  useBrief: () => ({ data: h.view, isError: h.isError }),
  useGenerateBrief: () => ({ mutate: h.mutate, error: h.error }),
}));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: () => ({ data: h.reviews }) }));

function show(view: BriefView | undefined, reviews: ReviewRecord[] = []) {
  h.view = view;
  h.reviews = reviews;
  return render(
    <NextIntlClientProvider locale="en" messages={{ brief, prReview }}>
      <BriefBanner prId="pr-1" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.isError = false;
  h.error = null;
  h.mutate.mockClear();
});
afterEach(cleanup);

describe("BriefBanner", () => {
  it("none: a Generate brief button that generates; the PR Brief label lives in OverviewTab", () => {
    show(makeBriefView({ status: "none", brief: null }));
    expect(screen.queryByText("PR Brief")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Generate brief" }));
    expect(h.mutate).toHaveBeenCalledTimes(1);
  });

  it("generating: skeleton with aria-busy instead of the summary", () => {
    show(makeBriefView({ status: "generating" }));
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.queryByText("Adds a rate limiter to the pulls routes.")).not.toBeInTheDocument();
  });

  it("error with old brief: message + not-refreshed note, old brief visible", () => {
    show(makeBriefView({ last_error: { code: "llm_failed", message: "raw upstream text" } }));
    expect(screen.getByRole("alert")).toHaveTextContent("The model request failed. Try again in a moment.");
    expect(screen.getByRole("alert")).toHaveTextContent("Not refreshed — showing the previous brief");
    expect(screen.queryByText("raw upstream text")).not.toBeInTheDocument();
    expect(screen.getByText("Adds a rate limiter to the pulls routes.")).toBeInTheDocument();
  });

  it("429: rate-limit message, previous brief visible with the not-refreshed note", () => {
    h.error = new ApiError("Too Many Requests", 429);
    show(makeBriefView());
    expect(screen.getByRole("alert")).toHaveTextContent("Too many requests. Try again in a minute.");
    expect(screen.getByRole("alert")).toHaveTextContent("Not refreshed — showing the previous brief");
    expect(screen.getByText("Adds a rate limiter to the pulls routes.")).toBeInTheDocument();
  });

  it("network error: request-failed message", () => {
    h.error = new TypeError("Failed to fetch");
    show(makeBriefView());
    expect(screen.getByRole("alert")).toHaveTextContent("The request failed. Try again.");
  });

  it("no request error: no local message (cleared by the next attempt)", () => {
    show(makeBriefView());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("a server generation error keeps its per-code message over a failed request", () => {
    h.error = new ApiError("down", 503, "llm_failed");
    show(makeBriefView({ last_error: { code: "llm_failed", message: "x" } }));
    expect(screen.getByRole("alert")).toHaveTextContent("The model request failed. Try again in a moment.");
    expect(screen.queryByText(/request failed\. Try again\./)).not.toBeInTheDocument();
  });

  it("other HTTP failure without a stored error: request-failed message", () => {
    h.error = new ApiError("boom", 500);
    show(makeBriefView({ status: "none", brief: null }));
    expect(screen.getByRole("alert")).toHaveTextContent("The request failed. Try again.");
    expect(screen.queryByText(/Not refreshed/)).not.toBeInTheDocument();
  });

  it("error without a brief: message only, no not-refreshed note", () => {
    show(makeBriefView({ status: "none", brief: null, last_error: { code: "llm_unavailable", message: "x" } }));
    expect(screen.getByRole("alert")).toHaveTextContent("No model is configured for the brief.");
    expect(screen.queryByText(/Not refreshed/)).not.toBeInTheDocument();
  });

  it("no completed review: summary only, no verdict text, no score ring; cost line from the brief", () => {
    show(makeBriefView({ brief: makePrBrief({ cost_usd: 0.014, tokens_in: 8200, tokens_out: 1300 }) }));
    expect(screen.getByText("Adds a rate limiter to the pulls routes.")).toBeInTheDocument();
    expect(screen.queryByText("Request changes")).not.toBeInTheDocument();
    expect(screen.queryByText(prReview.verdict.prScore)).not.toBeInTheDocument();
    expect(screen.getByText("$0.014")).toBeInTheDocument();
    expect(screen.getByText("8.2K→1.3K")).toBeInTheDocument();
  });

  it("null cost → em dash", () => {
    show(makeBriefView({ brief: makePrBrief({ cost_usd: null }) }));
    expect(screen.getByText("—")).toBeInTheDocument();
    expect(screen.queryByText(/\$/)).not.toBeInTheDocument();
  });

  it("with a review: VerdictBanner with that verdict, counts, score and the brief summary and cost", () => {
    show(makeBriefView({ brief: makePrBrief({ cost_usd: 0.014 }) }), [
      makeReview({ verdict: "request_changes", score: 42, findings: [makeFinding()] }),
    ]);
    expect(screen.queryByText("PR Brief")).not.toBeInTheDocument();
    expect(screen.getByText("Request changes")).toBeInTheDocument();
    expect(screen.getByText("42")).toBeInTheDocument();
    expect(screen.getByText(/1 findings · 1 blockers/)).toBeInTheDocument();
    expect(screen.getByText("Adds a rate limiter to the pulls routes.")).toBeInTheDocument();
    expect(screen.getByText("$0.014")).toBeInTheDocument();
  });

  it("stale marker with the 7-char sha and the refresh control, with and without a review", () => {
    const stale = makeBriefView({ stale: true });
    show(stale);
    expect(screen.getByText(`Stale — generated for ${BRIEF_HEAD_SHA.slice(0, 7)}`)).toBeInTheDocument();
    cleanup();
    show(stale, [makeReview()]);
    expect(screen.getByText(`Stale — generated for ${BRIEF_HEAD_SHA.slice(0, 7)}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Refresh brief" }));
    expect(h.mutate).toHaveBeenCalledTimes(1);
  });

  it("refresh is an icon-only button named Refresh brief (no visible text), with and without a review", () => {
    show(makeBriefView());
    const refresh = screen.getByRole("button", { name: "Refresh brief" });
    expect(refresh).toHaveAttribute("title", "Refresh brief");
    expect(refresh).toHaveTextContent("");
    fireEvent.click(refresh);
    expect(h.mutate).toHaveBeenCalledTimes(1);
    cleanup();
    show(makeBriefView(), [makeReview()]);
    expect(screen.getByRole("button", { name: "Refresh brief" })).toHaveTextContent("");
  });

  it("not stale: no stale marker", () => {
    show(makeBriefView());
    expect(screen.queryByText(/Stale/)).not.toBeInTheDocument();
  });
});
