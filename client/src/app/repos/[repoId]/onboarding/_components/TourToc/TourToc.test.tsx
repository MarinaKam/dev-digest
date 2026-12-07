import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingSectionKind } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { TourToc } from "./TourToc";

const KINDS: OnboardingSectionKind[] = [
  "architecture_overview",
  "critical_paths",
  "how_to_run",
  "guided_reading",
  "first_tasks",
];

afterEach(cleanup);

function renderToc() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <TourToc kinds={KINDS} />
    </NextIntlClientProvider>,
  );
}

describe("TourToc", () => {
  it("lists the five sections under 'On this page'", () => {
    renderToc();
    const nav = screen.getByRole("navigation", { name: "On this page" });
    const items = within(nav).getAllByRole("button");
    expect(items.map((b) => b.textContent)).toEqual([
      "Architecture overview",
      "Critical paths",
      "How to run locally",
      "Guided reading path",
      "First tasks",
    ]);
  });

  it("click scrolls to the section id (AC-10)", () => {
    const target = document.createElement("section");
    target.id = "tour-critical-paths";
    const scrollIntoView = vi.fn();
    target.scrollIntoView = scrollIntoView;
    document.body.appendChild(target);

    renderToc();
    fireEvent.click(screen.getByRole("button", { name: "Critical paths" }));

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    target.remove();
  });

  it("does nothing when the section is not on the page", () => {
    renderToc();
    expect(() => fireEvent.click(screen.getByRole("button", { name: "First tasks" }))).not.toThrow();
  });
});
