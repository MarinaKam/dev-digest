import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { TourSectionCard } from "./TourSectionCard";

afterEach(cleanup);

function renderCard() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <TourSectionCard id="critical_paths" title="Critical paths">
        <p>Card body</p>
      </TourSectionCard>
    </NextIntlClientProvider>,
  );
}

describe("TourSectionCard", () => {
  it("is open by default and carries the section id", () => {
    const { container } = renderCard();
    expect(screen.getByRole("button", { name: "Critical paths" })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Card body")).toBeInTheDocument();
    expect(container.querySelector("#critical_paths")).not.toBeNull();
  });

  it("toggles aria-expanded and the body on click", () => {
    renderCard();
    const button = screen.getByRole("button", { name: "Critical paths" });
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Card body")).toBeNull();
    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Card body")).toBeInTheDocument();
  });

  it.each([["Enter"], [" "]])("toggles once on key %j", (key) => {
    renderCard();
    const button = screen.getByRole("button", { name: "Critical paths" });
    fireEvent.keyDown(button, { key });
    expect(button).toHaveAttribute("aria-expanded", "false");
    fireEvent.keyDown(button, { key });
    expect(button).toHaveAttribute("aria-expanded", "true");
  });

  it("ignores other keys", () => {
    renderCard();
    const button = screen.getByRole("button", { name: "Critical paths" });
    fireEvent.keyDown(button, { key: "a" });
    expect(button).toHaveAttribute("aria-expanded", "true");
  });
});
