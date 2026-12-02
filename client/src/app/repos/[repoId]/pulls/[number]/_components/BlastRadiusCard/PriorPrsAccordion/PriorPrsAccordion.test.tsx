import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../messages/en/blast.json";
import { makeBlast } from "@/test/fixtures/blast";
import { PriorPrsAccordion } from "./PriorPrsAccordion";

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T10:00:00.000Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderAccordion(history = makeBlast().history) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <PriorPrsAccordion history={history} />
    </NextIntlClientProvider>,
  );
}

const header = () => screen.getByRole("button", { name: /Prior PRs touching these files/ });

describe("PriorPrsAccordion", () => {
  it("starts collapsed and opens on click", () => {
    renderAccordion();
    expect(header()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("#17")).toBeNull();
    fireEvent.click(header());
    expect(header()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("#17")).toBeInTheDocument();
    expect(screen.getByText("Retry failed charges")).toBeInTheDocument();
    expect(screen.getByText("1 hour ago")).toBeInTheDocument();
    expect(screen.getByText(/^Overlaps: /)).toBeInTheDocument();
  });

  it("shows the count in the header", () => {
    renderAccordion();
    expect(header()).toHaveTextContent("1");
  });

  it("shows the author and omits the date when merged_at is empty", () => {
    renderAccordion([
      { pr_number: 3, title: "Old", merged_at: "", author: "dana", files_overlap: ["a.ts", "b.ts"], notes: "" },
    ]);
    fireEvent.click(header());
    expect(screen.getByText("dana")).toBeInTheDocument();
    expect(screen.queryByText("·")).toBeNull();
    expect(screen.getByText("Overlaps: a.ts, b.ts")).toBeInTheDocument();
  });

  it("shows the empty text for no history", () => {
    renderAccordion([]);
    fireEvent.click(header());
    expect(screen.getByText("No prior PRs touched these files.")).toBeInTheDocument();
  });
});
