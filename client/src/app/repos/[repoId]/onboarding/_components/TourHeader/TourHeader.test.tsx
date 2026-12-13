import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingTour } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { makeBoundedTour, makeOnboardingTour, makeSkeletonTour } from "@/test/fixtures/onboarding";
import { TourHeader } from "./TourHeader";

const NOW = new Date("2026-12-06T10:05:00Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderHeader(tour: OnboardingTour, generating = false) {
  const onRegenerate = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <TourHeader tour={tour} repoName="axiom-lab" generating={generating} onRegenerate={onRegenerate} />
    </NextIntlClientProvider>,
  );
  return onRegenerate;
}

describe("TourHeader", () => {
  it("shows the title with the repo name and the subline with the age (AC-7)", () => {
    renderHeader(makeOnboardingTour());
    expect(screen.getByRole("heading", { name: "Onboarding for axiom-lab" })).toBeInTheDocument();
    expect(screen.getByText("axiom-lab")).toBeInTheDocument();
    expect(screen.getByText(/Generated from index of 120 files · last refreshed 5 minutes ago/)).toBeInTheDocument();
  });

  it("reads 'X of Y files' when files were left out (AC-8)", () => {
    renderHeader(makeBoundedTour());
    expect(screen.getByText(/index of 5000 of 12450 files/)).toBeInTheDocument();
  });

  it("shows the model and the cost (AC-29)", () => {
    renderHeader(makeOnboardingTour());
    expect(screen.getByText(/gpt-4\.1-mini · \$0\.004/)).toBeInTheDocument();
  });

  it("says 'no model call' for a skeleton made without a call (AC-29)", () => {
    renderHeader(makeSkeletonTour("llm_unavailable"));
    expect(screen.getByText(/· no model call/)).toBeInTheDocument();
    expect(screen.queryByText(/gpt-4\.1-mini/)).toBeNull();
  });

  it("Regenerate calls back and is disabled while generating (AC-6)", () => {
    const onRegenerate = renderHeader(makeOnboardingTour());
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(onRegenerate).toHaveBeenCalledTimes(1);
    cleanup();
    renderHeader(makeOnboardingTour(), true);
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
  });

  it("Share link copies location.href and announces Copied (AC-26)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    renderHeader(makeOnboardingTour());

    fireEvent.click(screen.getByRole("button", { name: "Share link" }));
    await act(async () => {});

    expect(writeText).toHaveBeenCalledWith(window.location.href);
    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copied"));
  });

  it("announces 'Copy failed' when the clipboard refuses (AC-26)", async () => {
    vi.stubGlobal("navigator", { clipboard: { writeText: vi.fn().mockRejectedValue(new Error("denied")) } });
    renderHeader(makeOnboardingTour());

    fireEvent.click(screen.getByRole("button", { name: "Share link" }));

    await waitFor(() => expect(screen.getByRole("status")).toHaveTextContent("Copy failed"));
  });
});
