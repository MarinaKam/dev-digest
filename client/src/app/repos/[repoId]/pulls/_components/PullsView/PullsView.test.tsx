import type { ReactNode } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrMeta, RepoAccessProblem } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/prReview.json";

const REPO = { id: "repo-1", name: "axiom-lab", full_name: "acme/axiom-lab", default_branch: "main" };

const state = vi.hoisted(() => ({
  pulls: undefined as PrMeta[] | undefined,
  problem: null as RepoAccessProblem | null,
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "repo-1" }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: () => "all", set: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: REPO }),
  useRepoNotFound: () => false,
}));
vi.mock("@/lib/hooks/pulls", () => ({
  usePulls: () => ({ data: state.pulls, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/lib/hooks/repos", () => ({
  useRefreshRepo: () => ({ mutate: vi.fn(), isPending: false }),
  useRepoAccess: () => ({ problem: state.problem, cloneStatus: "failed", retry: vi.fn(), retrying: false }),
}));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: () => ({ data: undefined }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { PullsView } from "./PullsView";

afterEach(() => {
  cleanup();
  state.pulls = undefined;
  state.problem = null;
});

function pr(number: number, title: string, status: PrMeta["status"]): PrMeta {
  return {
    id: `pr-${number}`,
    number,
    title,
    author: "tomek.w",
    branch: "feat/retry",
    base: "main",
    head_sha: "sha",
    additions: 20,
    deletions: 4,
    files_count: 2,
    status,
    updated_at: "2026-11-01T09:00:00.000Z",
    score: null,
  };
}

const FILTER_PLACEHOLDER = "Filter pull requests…";
const STORED = [pr(455, "Webhook retry with exponential backoff", "needs_review")];

function view() {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <PullsView />
    </NextIntlClientProvider>
  );
}

function renderView() {
  return render(view());
}

describe("PullsView", () => {
  it("lists the pull requests and their counts when GitHub can be reached", () => {
    state.pulls = STORED;
    renderView();

    expect(screen.getByText("Webhook retry with exponential backoff")).toBeInTheDocument();
    expect(screen.getByText("1 open · 1 need review")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(FILTER_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("hides the stored pull requests and their counts while the repo is unreachable", () => {
    state.pulls = STORED;
    state.problem = { code: "no_access", source: "clone", at: "2026-11-28T10:00:00.000Z" };
    renderView();

    expect(
      screen.getByRole("heading", { name: `DevDigest can’t read ${REPO.full_name} on GitHub` }),
    ).toBeInTheDocument();
    expect(screen.getByText("Pull requests will show again once GitHub access works.")).toBeInTheDocument();
    expect(screen.queryByText("Webhook retry with exponential backoff")).not.toBeInTheDocument();
    expect(screen.queryByText(/open · .* need review/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(FILTER_PLACEHOLDER)).not.toBeInTheDocument();
  });

  it("shows only the banner when the repo is unreachable and nothing is stored", () => {
    state.pulls = [];
    state.problem = { code: "auth_failed", source: "pr_sync", at: "2026-11-28T10:00:00.000Z" };
    renderView();

    expect(screen.getByRole("heading", { name: "GitHub rejected the token" })).toBeInTheDocument();
    expect(screen.queryByText("No pull requests")).not.toBeInTheDocument();
    expect(screen.queryByText(/open · .* need review/)).not.toBeInTheDocument();
  });

  it("swaps the banner for the list in one render once access works, and back when it is lost", () => {
    state.pulls = STORED;
    state.problem = { code: "no_access", source: "clone", at: "2026-11-28T10:00:00.000Z" };
    const { rerender } = renderView();
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByText("Webhook retry with exponential backoff")).not.toBeInTheDocument();

    state.problem = null;
    rerender(view());
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByText("Webhook retry with exponential backoff")).toBeInTheDocument();
    expect(screen.getByText("1 open · 1 need review")).toBeInTheDocument();

    state.problem = { code: "network", source: "pr_sync", at: "2026-11-28T10:05:00.000Z" };
    rerender(view());
    expect(screen.getByRole("heading", { name: "DevDigest can’t reach GitHub" })).toBeInTheDocument();
    expect(screen.queryByText("Webhook retry with exponential backoff")).not.toBeInTheDocument();
  });
});
