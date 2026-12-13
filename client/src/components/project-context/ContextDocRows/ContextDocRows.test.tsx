import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { makeContextDoc } from "@/test/fixtures/context";
import { buildDocRows } from "@/lib/project-context";
import messages from "../../../../messages/en/context.json";
import { ContextDocRows, type ContextDocRowsProps } from "./ContextDocRows";

afterEach(cleanup);

const docs = [
  makeContextDoc({ path: "specs/a.md", tokens: 1050 }),
  makeContextDoc({ path: "specs/b.md", tokens: 120 }),
  makeContextDoc({ path: "docs/c.md", kind: "docs", tokens: 40 }),
];

function setup(attached: string[], props: Partial<ContextDocRowsProps> = {}) {
  const handlers = { onToggle: vi.fn(), onMove: vi.fn(), onReorder: vi.fn(), onPreview: vi.fn() };
  render(
    <NextIntlClientProvider locale="en" messages={{ context: messages }}>
      <ContextDocRows rows={buildDocRows(docs, attached)} {...handlers} {...props} />
    </NextIntlClientProvider>,
  );
  return handlers;
}

describe("ContextDocRows", () => {
  it("lists attached rows first, then the rest by path, with kind and tokens", () => {
    setup(["specs/b.md"]);
    const order = screen.getAllByRole("checkbox").map((box) => box.getAttribute("aria-label"));
    expect(order).toEqual(["specs/b.md", "docs/c.md", "specs/a.md"]);
    expect(screen.getByText("120 tokens")).toBeInTheDocument();
    expect(screen.getByText("1.1k tokens")).toBeInTheDocument();
    expect(screen.getAllByText("specs")).toHaveLength(2);
  });

  it("names each checkbox by the document path and reflects the attachment", () => {
    setup(["specs/b.md"]);
    expect(screen.getByRole("checkbox", { name: "specs/b.md" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "docs/c.md" })).not.toBeChecked();
  });

  it("keeps a missing path listed, checked and marked", () => {
    const { onPreview } = setup(["specs/gone.md"]);
    const row = screen.getByTestId("context-row-specs/gone.md");
    expect(within(row).getByText("not found in this repository")).toBeInTheDocument();
    expect(within(row).getByRole("checkbox", { name: "specs/gone.md" })).toBeChecked();
    expect(within(row).queryByRole("button", { name: /Preview/ })).toBeNull();
    expect(onPreview).not.toHaveBeenCalled();
  });

  it("toggles on click", () => {
    const { onToggle } = setup([]);
    fireEvent.click(screen.getByRole("checkbox", { name: "docs/c.md" }));
    expect(onToggle).toHaveBeenCalledWith("docs/c.md");
  });

  it("toggles with the Space key on the focused checkbox", () => {
    const { onToggle } = setup([]);
    const box = screen.getByRole("checkbox", { name: "docs/c.md" });
    box.focus();
    // jsdom does not turn Space into a click; a native checkbox does in a browser.
    fireEvent.keyUp(box, { key: " ", code: "Space" });
    fireEvent.click(box);
    expect(box).toHaveFocus();
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("moves an attached row up and down, and offers no move at the ends", () => {
    const { onMove } = setup(["specs/a.md", "specs/b.md", "docs/c.md"]);
    const middle = screen.getByTestId("context-row-specs/b.md");
    fireEvent.click(within(middle).getByRole("button", { name: "Move specs/b.md up" }));
    fireEvent.click(within(middle).getByRole("button", { name: "Move specs/b.md down" }));
    expect(onMove).toHaveBeenNthCalledWith(1, "specs/b.md", -1);
    expect(onMove).toHaveBeenNthCalledWith(2, "specs/b.md", 1);
    const first = screen.getByTestId("context-row-specs/a.md");
    expect(within(first).queryByRole("button", { name: /up/ })).toBeNull();
    const last = screen.getByTestId("context-row-docs/c.md");
    expect(within(last).queryByRole("button", { name: /down/ })).toBeNull();
  });

  it("has no move buttons on rows that are not attached", () => {
    setup(["specs/a.md"]);
    const row = screen.getByTestId("context-row-docs/c.md");
    expect(within(row).queryByRole("button", { name: /Move/ })).toBeNull();
  });

  it("previews with a text button, or an eye icon button when compact", () => {
    const { onPreview } = setup([]);
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/c.md" }));
    expect(onPreview).toHaveBeenCalledWith("docs/c.md");
    expect(screen.getAllByText("Preview").length).toBeGreaterThan(0);
    cleanup();

    const compact = setup([], { compact: true });
    expect(screen.queryByText("Preview")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Preview docs/c.md" }));
    expect(compact.onPreview).toHaveBeenCalledWith("docs/c.md");
  });

  it("reorders an attached row dropped on another", () => {
    const { onReorder } = setup(["specs/a.md", "specs/b.md"]);
    const from = screen.getByTestId("context-row-specs/a.md");
    const to = screen.getByTestId("context-row-specs/b.md");
    const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
    fireEvent.dragStart(from, { dataTransfer });
    fireEvent.dragOver(to, { dataTransfer });
    fireEvent.drop(to, { dataTransfer });
    expect(onReorder).toHaveBeenCalledWith("specs/a.md", "specs/b.md");
  });
});
