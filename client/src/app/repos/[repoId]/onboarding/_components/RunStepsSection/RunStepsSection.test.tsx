import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { RunStepsSection } from "./RunStepsSection";

const writeText = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  writeText.mockReset();
  Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const steps = [
  { command: "pnpm install", note: "Install dependencies." },
  { command: "pnpm dev", note: null },
];

function renderSteps(list = steps) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <RunStepsSection steps={list} />
    </NextIntlClientProvider>,
  );
}

const copyButton = (command: string) => screen.getByRole("button", { name: `Copy command ${command}` });

describe("RunStepsSection", () => {
  it("lists commands with their notes", () => {
    renderSteps();
    expect(screen.getByText("pnpm install")).toBeInTheDocument();
    expect(screen.getByText("Install dependencies.")).toBeInTheDocument();
    expect(screen.getByText("pnpm dev")).toBeInTheDocument();
  });

  it("copies the command only, shows Copied for 2 s in a polite live region (AC-25)", async () => {
    writeText.mockResolvedValue(undefined);
    renderSteps();
    await act(async () => {
      fireEvent.click(copyButton("pnpm install"));
    });
    expect(writeText).toHaveBeenCalledWith("pnpm install");
    const live = screen.getByText("Copied");
    expect(live).toHaveAttribute("aria-live", "polite");
    expect(live).toHaveAttribute("role", "status");
    act(() => {
      vi.advanceTimersByTime(1_999);
    });
    expect(screen.getByText("Copied")).toBeInTheDocument();
    act(() => {
      vi.advanceTimersByTime(2);
    });
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("shows Copy failed when the clipboard rejects (EC-21)", async () => {
    writeText.mockRejectedValue(new Error("denied"));
    renderSteps();
    await act(async () => {
      fireEvent.click(copyButton("pnpm dev"));
    });
    expect(screen.getByText("Copy failed")).toBeInTheDocument();
    expect(screen.queryByText("Copied")).toBeNull();
  });

  it("shows the missing text when there are no steps (AC-22)", () => {
    renderSteps([]);
    expect(screen.getByText("No run scripts were found in the repository manifests")).toBeInTheDocument();
  });
});
