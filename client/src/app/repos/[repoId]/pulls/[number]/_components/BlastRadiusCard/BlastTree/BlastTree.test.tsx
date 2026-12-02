import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../messages/en/blast.json";
import { githubBlobUrl } from "@/lib/github-urls";
import { makeBlast } from "@/test/fixtures/blast";
import { BlastTree } from "./BlastTree";
import type { LinkFor } from "./types";

afterEach(cleanup);

const linkFor: LinkFor = (file, line) => githubBlobUrl("acme/shop", "a1b2c3d", file, line);

function renderTree(link: LinkFor = linkFor) {
  const blast = makeBlast();
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
      <BlastTree downstream={blast.downstream} changedSymbols={blast.changed_symbols} linkFor={link} />
    </NextIntlClientProvider>,
  );
}

const toggle = (name: string) => screen.getByRole("button", { name: `Show or hide the callers of ${name}` });

describe("BlastTree", () => {
  it("opens the first symbol only, and a click opens the second", () => {
    renderTree();
    expect(toggle("chargeCustomer()")).toHaveAttribute("aria-expanded", "true");
    expect(toggle("refundCharge()")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("postRefund")).toBeNull();
    fireEvent.click(toggle("refundCharge()"));
    expect(toggle("refundCharge()")).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("postRefund")).toBeInTheDocument();
  });

  it("links a caller to the blob at the indexed sha", () => {
    renderTree();
    const link = screen.getByRole("link", { name: "Open src/routes/checkout.ts:18 on GitHub" });
    expect(link).toHaveAttribute("href", githubBlobUrl("acme/shop", "a1b2c3d", "src/routes/checkout.ts", 18));
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
  });

  it("renders plain text when there is no link", () => {
    renderTree(() => undefined);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("src/routes/checkout.ts:18")).toBeInTheDocument();
  });

  it("shows endpoints and crons in separate rows", () => {
    renderTree();
    const endpoints = screen.getByRole("list", { name: "Endpoints" });
    const crons = screen.getByRole("list", { name: "Cron / jobs" });
    expect(within(endpoints).getByText("POST /checkout")).toBeInTheDocument();
    expect(within(endpoints).queryByText("renew-subscriptions")).toBeNull();
    expect(within(crons).getByText("renew-subscriptions")).toBeInTheDocument();
  });
});
