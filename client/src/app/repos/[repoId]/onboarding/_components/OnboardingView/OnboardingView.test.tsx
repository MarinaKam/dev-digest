import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingView as OnboardingViewData } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { makeRepo } from "@/test/fixtures/repos";
import {
  makeFailedView,
  makeGeneratingView,
  makeNoTourView,
  makeOnboardingView,
  makeUnavailableView,
} from "@/test/fixtures/onboarding";

const REPO = makeRepo({ id: "repo-1", full_name: "acme/axiom-lab" });

const h = vi.hoisted(() => ({
  view: undefined as OnboardingViewData | undefined,
  loading: false,
  error: false,
  refetch: vi.fn(),
  mutate: vi.fn(),
  pending: false,
}));

vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-1" }) }));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/lib/hooks/repos", () => ({ useRepos: () => ({ data: [REPO] }) }));
vi.mock("@/lib/hooks/onboarding", () => ({
  isOnboardingRunning: () => false,
  useOnboarding: () => ({ data: h.view, isLoading: h.loading, isError: h.error, refetch: h.refetch }),
  useGenerateOnboarding: () => ({ mutate: h.mutate, isPending: h.pending, isError: false, error: null }),
}));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children, crumb }: { children: ReactNode; crumb?: { label: string }[] }) => (
    <div>
      <nav aria-label="crumb">{crumb?.map((c) => c.label).join(" › ")}</nav>
      {children}
    </div>
  ),
}));
vi.mock("@/components/mermaid-diagram/MermaidDiagram/hooks/useMermaidSvg", () => ({
  useMermaidSvg: () => ({ ref: { current: null }, state: "ok" }),
}));

import { OnboardingView } from "./OnboardingView";

beforeEach(() => {
  h.view = makeOnboardingView();
  h.loading = false;
  h.error = false;
  h.pending = false;
  h.mutate.mockReset();
  h.refetch.mockReset();
});
afterEach(cleanup);

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <OnboardingView />
    </NextIntlClientProvider>,
  );
}

describe("OnboardingView", () => {
  it("shows the breadcrumb 'owner/repo › Onboarding Tour' (AC-1)", () => {
    renderView();
    expect(screen.getByRole("navigation", { name: "crumb" })).toHaveTextContent("acme/axiom-lab › Onboarding Tour");
  });

  it("loading: shows a skeleton and no tour", () => {
    h.view = undefined;
    h.loading = true;
    renderView();
    expect(screen.queryByRole("heading")).toBeNull();
  });

  it("error: shows the error state and retries", () => {
    h.view = undefined;
    h.error = true;
    renderView();
    expect(screen.getByText("Couldn’t load the onboarding tour")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(h.refetch).toHaveBeenCalled();
  });

  it("unavailable: empty text and no Generate button (AC-3)", () => {
    h.view = makeUnavailableView();
    renderView();
    expect(screen.getByText("This repository is not cloned and indexed yet")).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("none: Generate onboarding tour and the one-call line, without 'indexes' (AC-4)", () => {
    h.view = makeNoTourView();
    renderView();
    expect(screen.getByText(/one model call of about 5,000 input tokens/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/indexes/i);
    fireEvent.click(screen.getByRole("button", { name: "Generate onboarding tour" }));
    expect(h.mutate).toHaveBeenCalledWith("repo-1");
  });

  it("generating without a tour: 'Generating…' and the button disabled (AC-5, AC-6)", () => {
    h.view = makeGeneratingView();
    renderView();
    expect(screen.getByText("Generating…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Generate onboarding tour" })).toBeDisabled();
  });

  it("generating with a tour: Regenerate is disabled (AC-6)", () => {
    h.view = makeOnboardingView({ state: "generating" });
    renderView();
    expect(screen.getByRole("button", { name: "Generating…" })).toBeDisabled();
    expect(screen.getAllByRole("region")).toHaveLength(5);
  });

  it("a click on Generate while the start request is pending is disabled (AC-6)", () => {
    h.view = makeNoTourView();
    h.pending = true;
    renderView();
    expect(screen.getByRole("button", { name: "Generate onboarding tour" })).toBeDisabled();
  });

  it("failed: shows the server message as text, and the hint when there is none", () => {
    h.view = makeOnboardingView({ state: "failed", tour: null, error: "The tour could not be generated. Try again." });
    renderView();
    expect(screen.getByText("The tour could not be generated. Try again.")).toBeInTheDocument();
    expect(screen.queryByText(/Try again with Regenerate/)).toBeNull();
    cleanup();
    h.view = makeOnboardingView({ state: "failed", tour: null, error: null });
    renderView();
    expect(screen.getByText("Try again with Regenerate.")).toBeInTheDocument();
  });

  it("failed: message and Regenerate", () => {
    h.view = makeFailedView();
    renderView();
    expect(screen.getByText("The last generation failed")).toBeInTheDocument();
    expect(screen.getByText("Generation failed")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
    expect(h.mutate).toHaveBeenCalledWith("repo-1");
  });

  it("ready: header, subline, buttons, 'On this page' with 5 items and 5 open cards in order (AC-7)", () => {
    renderView();
    expect(screen.getByRole("heading", { level: 1, name: "Onboarding for axiom-lab" })).toBeInTheDocument();
    expect(screen.getByText(/Generated from index of 120 files/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Regenerate" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Share link" })).toBeInTheDocument();

    const toc = screen.getByRole("navigation", { name: "On this page" });
    expect(within(toc).getAllByRole("button")).toHaveLength(5);

    // The card toggle's chevron is aria-hidden, so the accessible name is the title alone.
    const names = ["Architecture overview", "Critical paths", "How to run locally", "Guided reading path", "First tasks"];
    const toggles = screen.getAllByRole("button", { expanded: true });
    expect(toggles.map((el) => el.textContent?.replace("›", ""))).toEqual(names);
  });

  it("ready + stale: shows the stale notice (AC-9)", () => {
    h.view = makeOnboardingView({ stale: true });
    renderView();
    expect(screen.getByText("Index changed since this tour — Regenerate")).toBeInTheDocument();
  });
});
