import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import prReview from "../../../../messages/en/prReview.json";
import shell from "../../../../messages/en/shell.json";
import { makePrFile } from "@/test/fixtures/smart-diff";
import { FileCard } from "./FileCard";

const PATCH = ["@@ -8,3 +10,5 @@", " export function retry() {", "+const retries = 3;", "+const key = 1;", " }"].join("\n");
const FILE = makePrFile({ path: "src/retry.ts", patch: PATCH });
const BIG = makePrFile({ path: "src/big.ts", patch: PATCH, additions: 500, deletions: 0 });
const LONG_PATCH = [
  "@@ -1,0 +1,40 @@",
  ...Array.from({ length: 40 }, (_, i) => `+const v${i + 1} = ${i + 1};`),
].join("\n");
const LONG = makePrFile({ path: "src/long.ts", patch: LONG_PATCH });
const scrollIntoView = vi.fn();

function renderCard(props: Partial<React.ComponentProps<typeof FileCard>> & { file?: typeof FILE }) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ shell, prReview }}>
      <FileCard file={FILE} {...props} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  scrollIntoView.mockClear();
  HTMLElement.prototype.scrollIntoView = scrollIntoView;
});
afterEach(cleanup);

describe("FileCard target", () => {
  it("highlights the target line row and scrolls it into view", () => {
    const { container } = renderCard({ target: { path: "src/retry.ts", line: 11 } });

    const row = container.querySelector("[data-target-line]");
    expect(row).toHaveTextContent("const retries = 3;");
    expect(container.querySelectorAll("[data-target-line]")).toHaveLength(1);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(row).toHaveStyle({
      boxShadow: "inset 3px 0 0 var(--accent)",
      backgroundImage: "linear-gradient(var(--accent-bg), var(--accent-bg))",
    });
    expect(row).toHaveStyle({ backgroundColor: "var(--code-add)" });
    expect(container.firstElementChild).toHaveStyle({ boxShadow: "0 0 0 2px var(--accent), 0 0 0 5px var(--accent-bg)" });
  });

  it("a medium tone colours the ring and the row bar with the warn variable", () => {
    const { container } = renderCard({ target: { path: "src/retry.ts", line: 11, tone: "medium" } });
    expect(container.querySelector("[data-target-line]")).toHaveStyle({ boxShadow: "inset 3px 0 0 var(--warn)" });
    expect(container.firstElementChild).toHaveStyle({ borderColor: "var(--warn)" });
    expect((container.firstElementChild as HTMLElement).style.boxShadow).toContain("0 0 0 2px var(--warn)");
  });

  it("a range highlights every new-file line in it and none outside", () => {
    const { container } = renderCard({ target: { path: "src/retry.ts", line: 11, end: 12 } });
    const rows = [...container.querySelectorAll("[data-target-line]")];
    expect(rows.map((r) => r.getAttribute("data-target-line"))).toEqual(["11", "12"]);
  });

  it("the outside note shows only when no line of the range is shown", () => {
    renderCard({ target: { path: "src/retry.ts", line: 99, end: 100 }, outsideNote: "outside" });
    expect(screen.getByRole("note")).toBeInTheDocument();
    cleanup();
    renderCard({ target: { path: "src/retry.ts", line: 9, end: 11 }, outsideNote: "outside" });
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
  });

  it("an early target line scrolls the card itself (header stays visible)", () => {
    const { container } = renderCard({ target: { path: "src/retry.ts", line: 11 } });

    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(container.firstElementChild);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "start" });
  });

  it("a later target line is centred, not scrolled under the sticky bars", () => {
    const { container } = renderCard({ file: LONG, target: { path: "src/long.ts", line: 30 } });

    const row = container.querySelector("[data-target-line]");
    expect(row).toHaveTextContent("const v30 = 30;");
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(row);
    expect(scrollIntoView).toHaveBeenCalledWith({ block: "center" });
  });

  it("opens a large file that is the target", () => {
    renderCard({ file: BIG, target: { path: "src/big.ts", line: 11 } });

    expect(screen.getByRole("button", { name: /src\/big\.ts/ })).toHaveAttribute("aria-expanded", "true");
  });

  it("line not among the shown lines -> card open, header scrolled, the outsideNote text rendered", () => {
    const { container } = renderCard({
      target: { path: "src/retry.ts", line: 99 },
      outsideNote: "Line 99 is outside.",
    });

    expect(screen.getByRole("note")).toHaveTextContent("Line 99 is outside.");
    expect(container.querySelector("[data-target-line]")).toBeNull();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(container.firstElementChild);
    expect(container.firstElementChild).toHaveAttribute("data-target", "true");
    expect(container.firstElementChild).toHaveStyle({ borderColor: "var(--accent)" });
  });

  it("does nothing for another file or without a target", () => {
    const { container } = renderCard({ target: { path: "other.ts", line: 11 } });

    expect(container.querySelector("[data-target-line]")).toBeNull();
    expect(container.firstElementChild).not.toHaveAttribute("data-target");
    expect(container.firstElementChild).not.toHaveStyle({ borderColor: "var(--accent)" });
    expect(container.firstElementChild).not.toHaveStyle({ boxShadow: "0 0 0 2px var(--accent), 0 0 0 5px var(--accent-bg)" });
    expect(container.querySelector("[style*='inset 3px']")).toBeNull();
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });
});
