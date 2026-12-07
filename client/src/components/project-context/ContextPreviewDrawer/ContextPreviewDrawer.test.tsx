import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { makeContextDocContent } from "@/test/fixtures/context";
import messages from "../../../../messages/en/context.json";

const hooks = vi.hoisted(() => ({
  state: {} as { data?: unknown; isLoading?: boolean; isError?: boolean },
  refetch: vi.fn(),
}));

vi.mock("@/lib/hooks/context", () => ({
  useContextFile: () => ({ isLoading: false, isError: false, refetch: hooks.refetch, ...hooks.state }),
}));

import { ContextPreviewDrawer } from "./ContextPreviewDrawer";

afterEach(cleanup);

function renderDrawer(attached = false, onToggle = vi.fn(), onClose = vi.fn()) {
  const ui = (isAttached: boolean) => (
    <NextIntlClientProvider locale="en" messages={{ context: messages }}>
      <ContextPreviewDrawer
        repoId="r1"
        path="specs/a.md"
        attached={isAttached}
        onToggle={onToggle}
        onClose={onClose}
      />
    </NextIntlClientProvider>
  );
  const view = render(ui(attached));
  return { onToggle, onClose, rerender: (isAttached: boolean) => view.rerender(ui(isAttached)) };
}

describe("ContextPreviewDrawer", () => {
  it("shows the path, kind, usage, tokens and the rendered body", () => {
    hooks.state = {
      data: makeContextDocContent({
        path: "specs/a.md",
        kind: "specs",
        tokens: 4200,
        used_by_agents: 2,
        content: "# Heading\n\nBody text.",
      }),
    };
    renderDrawer();
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.getByText("specs")).toBeInTheDocument();
    expect(screen.getByText("Used by 2 agents")).toBeInTheDocument();
    expect(screen.getByText("4.2k tokens")).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Heading" })).toBeInTheDocument();
  });

  it("says 'Used by 1 agent' in the singular", () => {
    hooks.state = { data: makeContextDocContent({ used_by_agents: 1 }) };
    renderDrawer();
    expect(screen.getByText("Used by 1 agent")).toBeInTheDocument();
  });

  it("toggles Attach and Attached through onToggle", () => {
    hooks.state = { data: makeContextDocContent() };
    const { onToggle, rerender } = renderDrawer(false);
    const attach = screen.getByRole("button", { name: "Attach" });
    expect(attach).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(attach);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(true);
    const attached = screen.getByRole("button", { name: "Attached" });
    expect(attached).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(attached);
    expect(onToggle).toHaveBeenCalledTimes(2);
  });

  it("does not render raw HTML from the document", () => {
    hooks.state = { data: makeContextDocContent({ content: '<img src="x" onerror="alert(1)">\n\n<b>raw</b> text' }) };
    renderDrawer();
    expect(document.querySelector("img")).toBeNull();
    expect(document.querySelector("b")).toBeNull();
  });

  it("closes through the close button", () => {
    hooks.state = { data: makeContextDocContent() };
    const { onClose } = renderDrawer();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onClose).toHaveBeenCalled();
  });

  it("shows the title and no attach button while loading", () => {
    hooks.state = { isLoading: true };
    renderDrawer();
    expect(screen.getByText("specs/a.md")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Attach" })).toBeNull();
  });

  it("shows an error with a retry", () => {
    hooks.state = { isError: true };
    renderDrawer();
    expect(screen.getByRole("alert")).toHaveTextContent("Couldn’t load the document");
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(hooks.refetch).toHaveBeenCalled();
  });

  it("shows an empty state for an empty document", () => {
    hooks.state = { data: makeContextDocContent({ content: "  \n" }) };
    renderDrawer();
    expect(screen.getByText("This document is empty.")).toBeInTheDocument();
  });
});
