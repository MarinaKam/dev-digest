import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../messages/en/blast.json";
import { makeBlast } from "@/test/fixtures/blast";
import { BlastGraph } from "./BlastGraph";

afterEach(cleanup);

function renderGraph(blast = makeBlast()) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastGraph blast={blast} />
    </NextIntlClientProvider>,
  );
}

const nodeOf = (text: string) => screen.getByText(text, { selector: "text" }).closest("g") as SVGGElement;

describe("BlastGraph", () => {
  it("renders the four counted column headers and the legend", () => {
    renderGraph();
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    for (const h of ["2 SYMBOLS", "5 CALLERS", "4 ENDPOINTS", "2 CRONS"]) {
      expect(screen.getByText(h)).toBeInTheDocument();
    }
    expect(screen.getByText("Changed symbol")).toBeInTheDocument();
    expect(screen.getByText("Cron / job")).toBeInTheDocument();
  });

  it("shows symbol, caller, endpoint and cron labels with tooltips", () => {
    renderGraph();
    expect(screen.getByText("chargeCustomer()")).toBeInTheDocument();
    expect(screen.getByText("checkout.ts:18")).toBeInTheDocument();
    expect(screen.getByText("renew-subscriptions", { selector: "text" })).toBeInTheDocument();
    expect(nodeOf("chargeCustomer()").querySelector("title")?.textContent).toBe(
      "chargeCustomer (function) — src/billing/charge.ts",
    );
    expect(nodeOf("postCheckout").querySelector("title")?.textContent).toBe(
      "postCheckout — src/routes/checkout.ts:18",
    );
  });

  it("dims an unrelated caller while a symbol is hovered, and restores on leave", () => {
    renderGraph();
    const symbol = nodeOf("chargeCustomer()");
    fireEvent.mouseEnter(symbol);
    expect(nodeOf("postRefund")).toHaveAttribute("data-dimmed", "true");
    expect(nodeOf("postCheckout")).not.toHaveAttribute("data-dimmed");
    fireEvent.mouseLeave(symbol);
    expect(nodeOf("postRefund")).not.toHaveAttribute("data-dimmed");
  });

  it("dims nothing when a caller is hovered", () => {
    renderGraph();
    fireEvent.mouseEnter(nodeOf("postCheckout"));
    expect(nodeOf("postRefund")).not.toHaveAttribute("data-dimmed");
  });

  it("shows the empty text without callers", () => {
    renderGraph(makeBlast({ downstream: [] }));
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
  });

  it("keeps the column headers and the legend when there are no callers", () => {
    renderGraph(makeBlast({ downstream: [] }));
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    for (const h of ["2 SYMBOLS", "0 CALLERS", "0 ENDPOINTS", "0 CRONS"]) {
      expect(screen.getByText(h)).toBeInTheDocument();
    }
    expect(screen.getByText("Changed symbol")).toBeInTheDocument();
  });

  it("scrolls the svg horizontally in its own wrapper, outside the legend", () => {
    renderGraph();
    const scroller = screen.getByRole("img", { name: "Blast radius graph" }).parentElement as HTMLElement;
    expect(scroller).toHaveAttribute("data-testid", "blast-graph-scroll");
    expect(scroller.style.overflowX).toBe("auto");
    expect(scroller).not.toContainElement(screen.getByText("Changed symbol"));
  });
});
