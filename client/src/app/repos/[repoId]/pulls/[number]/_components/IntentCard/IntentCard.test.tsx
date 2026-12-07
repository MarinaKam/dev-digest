import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import prReview from "../../../../../../../../messages/en/prReview.json";
import { IntentCard } from "./IntentCard";

const h = vi.hoisted(() => ({ data: undefined as unknown, loading: true, recompute: vi.fn() }));

vi.mock("@/lib/hooks/intent", () => ({
  useIntent: () => ({ data: h.data, isLoading: h.loading, isError: false, refetch: vi.fn() }),
  useRecomputeIntent: () => ({ isPending: false, mutate: h.recompute }),
}));

function show(footer?: ReactNode, prId = "pr-1") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview }}>
      <IntentCard prId={prId} footer={footer} />
    </NextIntlClientProvider>,
  );
}

function withIntent(inScope: string[], outOfScope: string[]) {
  h.loading = false;
  h.data = { intent: "Protect the API.", confidence: "high", in_scope: inScope, out_of_scope: outOfScope, sources: [] };
}

beforeEach(() => {
  h.data = undefined;
  h.loading = true;
  localStorage.clear();
  h.recompute.mockClear();
});
afterEach(cleanup);

describe("IntentCard footer", () => {
  it("renders the footer inside the card, after the body, under a divider", () => {
    const { container } = show(<p>Footer content</p>);
    const footer = screen.getByText("Footer content").parentElement as HTMLElement;
    const card = container.firstElementChild as HTMLElement;
    expect(card).toContainElement(footer);
    expect(card.lastElementChild).toBe(footer);
    expect(footer).toHaveStyle({ borderTop: "1px solid var(--border)" });
  });

  it("without a footer nothing extra is rendered", () => {
    const { container } = show();
    const card = container.firstElementChild as HTMLElement;
    expect(card.children).toHaveLength(2);
  });
});

describe("IntentCard recompute", () => {
  it("is an icon-only button with a tooltip that recomputes", () => {
    withIntent([], []);
    show();
    const button = screen.getByRole("button", { name: "Recompute" });
    expect(button).toHaveAttribute("title", "Recompute");
    expect(button).toHaveTextContent("");
    fireEvent.click(button);
    expect(h.recompute).toHaveBeenCalledTimes(1);
  });
});

describe("IntentCard scope toggle", () => {
  it("is collapsed by default: intent visible, scope lists not in the document", () => {
    withIntent(["rate limit"], ["billing"]);
    show();
    expect(screen.getByText("“Protect the API.”")).toBeInTheDocument();
    const toggle = screen.getByRole("button", { name: "Scope · 1 in · 1 out" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("rate limit")).not.toBeInTheDocument();
    expect(screen.queryByText("In scope")).not.toBeInTheDocument();
  });

  it("click expands the lists, sets aria-expanded and remembers it per PR", () => {
    withIntent(["rate limit"], ["billing"]);
    show();
    const toggle = screen.getByRole("button", { name: "Scope · 1 in · 1 out" });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle).toHaveAttribute("aria-controls", screen.getByText("In scope").closest("[id]")?.id);
    expect(screen.getByText("rate limit")).toBeInTheDocument();
    expect(screen.getByText("billing")).toBeInTheDocument();
    expect(localStorage.getItem("intent-scope-open:pr-1")).toBe("1");
    fireEvent.click(toggle);
    expect(screen.queryByText("rate limit")).not.toBeInTheDocument();
    expect(localStorage.getItem("intent-scope-open:pr-1")).toBe("0");
  });

  it("expanded scope shows every item in full, outside any fixed-height or clipping ancestor", () => {
    const inItems = Array.from({ length: 6 }, (_, i) => `in item ${i + 1}`);
    const outItems = Array.from({ length: 4 }, (_, i) => `out item ${i + 1}`);
    withIntent(inItems, outItems);
    show(<p>Risk footer</p>);
    fireEvent.click(screen.getByRole("button", { name: "Scope · 6 in · 4 out" }));
    for (const item of [...inItems, ...outItems]) {
      expect(screen.getByText(item)).toBeInTheDocument();
      for (let el = screen.getByText(item) as HTMLElement | null; el && el !== document.body; el = el.parentElement) {
        expect(el.style.height).toBe("");
        expect(el.style.maxHeight).toBe("");
        expect(["", "visible"]).toContain(el.style.overflow);
        expect(["", "visible"]).toContain(el.style.overflowY);
      }
    }
  });

  it("restores the open state from localStorage for that PR only", () => {
    withIntent(["rate limit"], []);
    localStorage.setItem("intent-scope-open:pr-1", "1");
    show();
    expect(screen.getByText("rate limit")).toBeInTheDocument();
    cleanup();
    show(undefined, "pr-2");
    expect(screen.queryByText("rate limit")).not.toBeInTheDocument();
  });

  it("no toggle when both lists are empty", () => {
    withIntent([], []);
    show();
    expect(screen.getByText("“Protect the API.”")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Scope/ })).not.toBeInTheDocument();
  });
});
