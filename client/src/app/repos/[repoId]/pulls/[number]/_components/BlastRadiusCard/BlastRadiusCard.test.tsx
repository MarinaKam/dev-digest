import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadius } from "@devdigest/shared";
import blast from "../../../../../../../../messages/en/blast.json";
import { makeBlast, makeDownstream } from "@/test/fixtures/blast";
import { BlastRadiusCard } from "./BlastRadiusCard";

const h = vi.hoisted(() => ({
  set: vi.fn(),
  resync: vi.fn(),
  refetch: vi.fn(),
  view: null as string | null,
  query: {} as { data?: BlastRadius; isLoading?: boolean; isError?: boolean },
}));

vi.mock("@/lib/hooks/blast", () => ({
  useBlastRadius: () => ({ refetch: h.refetch, isLoading: false, isError: false, ...h.query }),
  useRefreshBlast: () => vi.fn(),
}));
vi.mock("@/lib/hooks/repo-intel", () => ({
  useRepoIntelStatus: () => ({ data: undefined }),
  useResyncRepoIntel: () => ({ mutate: h.resync, isPending: false }),
}));
vi.mock("@/lib/query-params", () => ({
  useQueryParams: () => ({ get: (k: string) => (k === "blast" ? h.view : null), set: h.set }),
}));

function renderCard(headSha = "a1b2c3d") {
  return render(
    <NextIntlClientProvider locale="en" messages={{ blast }}>
      <BlastRadiusCard prId="pr-1" repoId="repo-1" repoFullName="acme/shop" headSha={headSha} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.set.mockClear();
  h.resync.mockClear();
  h.refetch.mockClear();
  h.view = null;
  h.query = { data: makeBlast() };
});
afterEach(cleanup);

describe("BlastRadiusCard", () => {
  it("shows a skeleton while loading and no map", () => {
    h.query = { isLoading: true };
    renderCard();
    expect(screen.getByText("Blast radius")).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("shows ErrorState with retry when loading failed without data", () => {
    h.query = { isError: true };
    renderCard();
    expect(screen.getByText("Could not load the blast radius")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(h.refetch).toHaveBeenCalledTimes(1);
  });

  it("renders the full map with a GitHub link to the exact line at the indexed sha", () => {
    renderCard();
    expect(screen.getByText("symbols")).toBeInTheDocument();
    expect(screen.queryByText(/changed symbols reach/)).not.toBeInTheDocument();
    const link = screen.getByRole("link", { name: "Open src/routes/checkout.ts:18 on GitHub" });
    expect(link).toHaveAttribute("href", "https://github.com/acme/shop/blob/a1b2c3d/src/routes/checkout.ts#L18");
    expect(screen.getByRole("button", { name: /Prior PRs touching these files/ })).toBeInTheDocument();
    expect(screen.queryByText(/Incomplete index/)).not.toBeInTheDocument();
  });

  it("says there are no callers only for a full index, and shows no badge", () => {
    h.query = { data: makeBlast({ downstream: [makeDownstream({ callers: [] })] }) };
    renderCard();
    expect(screen.getByText("2 changed symbol(s), no downstream callers found.")).toBeInTheDocument();
    expect(screen.queryByText("Incomplete index")).not.toBeInTheDocument();
  });

  it("graph view with no callers shows the graph empty text, not the tree text", () => {
    h.view = "graph";
    h.query = { data: makeBlast({ downstream: [makeDownstream({ callers: [] })] }) };
    renderCard();
    expect(screen.getByText("No downstream callers to graph.")).toBeInTheDocument();
    expect(screen.queryByText(/no downstream callers found/)).not.toBeInTheDocument();
  });

  it("shows the badge with the reason and calls resync when degraded; hides the no-callers text", () => {
    h.query = {
      data: makeBlast({
        downstream: [makeDownstream({ callers: [] })],
        degraded: true,
        reason: "index_partial",
        index_status: "partial",
      }),
    };
    renderCard();
    expect(screen.getByText("Incomplete index")).toBeInTheDocument();
    expect(screen.getByText("The index is partial, so some callers may be missing.")).toBeInTheDocument();
    expect(screen.queryByText(/no downstream callers found/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resync" }));
    expect(h.resync).toHaveBeenCalledTimes(1);
  });

  it("hints when the indexed sha differs from the PR head", () => {
    renderCard("ffff0000");
    expect(screen.getByText(/Caller lines come from the indexed commit a1b2c3d; the PR head is ffff000/)).toBeInTheDocument();
  });

  it("does not hint when the shas match", () => {
    renderCard();
    expect(screen.queryByText(/Caller lines come from/)).not.toBeInTheDocument();
  });

  it("switches tree to graph through the query param", () => {
    renderCard();
    expect(screen.getByRole("button", { name: "Tree" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: "Full screen" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Graph" }));
    expect(h.set).toHaveBeenCalledWith("blast", "graph");
  });

  it("renders the graph and opens the full-screen modal in graph view", () => {
    h.view = "graph";
    renderCard();
    expect(screen.getByRole("img", { name: "Blast radius graph" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Full screen" }));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });
});
