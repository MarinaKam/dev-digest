import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingDegradedReason, OnboardingTour } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { makeOnboardingTour, makePartialTour, makeSkeletonTour } from "@/test/fixtures/onboarding";
import { TourBanners } from "./TourBanners";

afterEach(cleanup);

function renderBanners(tour: OnboardingTour, opts: { stale?: boolean; generating?: boolean } = {}) {
  const onRegenerate = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <TourBanners tour={tour} stale={opts.stale ?? false} generating={opts.generating ?? false} onRegenerate={onRegenerate} />
    </NextIntlClientProvider>,
  );
  return onRegenerate;
}

describe("TourBanners", () => {
  it("shows nothing for a fresh narrative tour", () => {
    renderBanners(makeOnboardingTour());
    expect(screen.queryByRole("status")).toBeNull();
  });

  it("stale: 'Index changed since this tour — Regenerate' starts a regeneration (AC-9)", () => {
    const onRegenerate = renderBanners(makeOnboardingTour(), { stale: true });
    fireEvent.click(screen.getByRole("button", { name: "Index changed since this tour — Regenerate" }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("partial: 'Built from a partial index: <reason>' (AC-19a)", () => {
    renderBanners(makePartialTour("soft_budget"));
    expect(
      screen.getByText("Built from a partial index: the indexer stopped at its time budget"),
    ).toBeInTheDocument();
  });

  it.each([
    ["index_not_full", "The index is incomplete: the narrative was not generated"],
    ["no_rank", "The index has no ranked files: the narrative was not generated"],
    ["llm_failed", "The model call failed: showing the facts only"],
    ["llm_timeout", "The model call timed out: showing the facts only"],
    ["llm_invalid_output", "The model returned an answer that could not be used: showing the facts only"],
    ["llm_unavailable", "The model is not available: showing the facts only"],
  ] satisfies [OnboardingDegradedReason, string][])("skeleton %s: banner text and Regenerate (AC-21)", (reason, text) => {
    const onRegenerate = renderBanners(makeSkeletonTour(reason));
    expect(screen.getByText(text, { exact: false })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
  });

  it("disables Regenerate while a generation runs (AC-6)", () => {
    renderBanners(makeSkeletonTour("llm_failed"), { stale: true, generating: true });
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
  });
});
