import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { OnboardingTourFile } from "@devdigest/shared";
import onboardingTour from "../../../../../../../messages/en/onboardingTour.json";
import { FileListSection } from "./FileListSection";

afterEach(cleanup);

const file = (over: Partial<OnboardingTourFile> = {}): OnboardingTourFile => ({
  path: "src/app/main.ts",
  why: "Entry point that wires the app.",
  rank: 0.4,
  percentile: 99,
  hotness: 0.5,
  ...over,
});

function renderList(files: OnboardingTourFile[], kind: "critical_paths" | "guided_reading" = "critical_paths") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ onboardingTour }}>
      <FileListSection kind={kind} files={files} owner="acme" name="shop" sha="abc123" />
    </NextIntlClientProvider>,
  );
}

describe("FileListSection", () => {
  it("links the path to GitHub in a new tab without opener (AC-24)", () => {
    renderList([file({ path: "src/db client.ts" })]);
    const link = screen.getByRole("link", { name: "src/db client.ts" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/shop/blob/abc123/src/db%20client.ts");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    const open = screen.getByRole("link", { name: "Open src/db client.ts on GitHub" });
    expect(open).toHaveAttribute("href", link.getAttribute("href"));
    expect(open).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("shows percentile and why; Open only for critical paths", () => {
    renderList([file()], "guided_reading");
    expect(screen.getByText("top 99%")).toBeInTheDocument();
    expect(screen.getByText("Entry point that wires the app.")).toBeInTheDocument();
    expect(screen.queryByText("Open")).toBeNull();
  });

  it("omits why when it is null", () => {
    renderList([file({ why: null })]);
    expect(screen.queryByText("Entry point that wires the app.")).toBeNull();
  });

  it("shows the import-graph-only note when every hotness is 0 (AC-12)", () => {
    renderList([file({ hotness: 0 }), file({ path: "b.ts", hotness: 0 })]);
    expect(screen.getByText("Order comes from the import graph only (no change history).")).toBeInTheDocument();
  });

  it("omits the note when some hotness is above 0", () => {
    renderList([file({ hotness: 0 }), file({ path: "b.ts", hotness: 0.3 })]);
    expect(screen.queryByText(/import graph only/)).toBeNull();
  });

  it("keeps the full long path in the title (EC-22)", () => {
    const long = `${"very/deep/".repeat(30)}file.ts`;
    renderList([file({ path: long })]);
    expect(screen.getByRole("link", { name: long })).toHaveAttribute("title", long);
  });

  it("shows the missing text when the list is empty (AC-22)", () => {
    const { unmount } = renderList([], "critical_paths");
    expect(screen.getByText("No ranked files were found in the index")).toBeInTheDocument();
    unmount();
    renderList([], "guided_reading");
    expect(screen.getByText("No ranked files were found in the index")).toBeInTheDocument();
  });
});
