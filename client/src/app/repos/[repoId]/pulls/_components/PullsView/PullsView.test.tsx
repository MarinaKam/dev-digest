import type { ReactNode } from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrMeta, RepoAccessProblem } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import messages from "../../../../../../../messages/en/prReview.json";

const REPO = { id: "repo-1", full_name: "acme/axiom-lab", clone_status: "ready" };

// What the one PR-list read answered: data, or an error, as TanStack Query holds it.
const read = vi.hoisted(() => ({
  pulls: undefined as PrMeta[] | undefined,
  error: null as unknown,
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ repoId: "repo-1" }),
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("@/lib/query-params", () => ({ useQueryParams: () => ({ get: () => "all", set: vi.fn() }) }));
vi.mock("@/lib/repo-context", () => ({ useRepoNotFound: () => false }));
vi.mock("@/lib/hooks/pulls", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/pulls")>()),
  usePulls: () => ({ data: read.pulls, isLoading: false, error: read.error, refetch: vi.fn() }),
}));
vi.mock("@/lib/hooks/repos", async (orig) => ({
  ...(await orig<typeof import("@/lib/hooks/repos")>()),
  useRepos: () => ({ data: [{ ...REPO, access_problem: null }] }),
  useRefreshRepo: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/hooks/reviews", () => ({ usePrReviews: () => ({ data: undefined }) }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

import { PullsView } from "./PullsView";

afterEach(() => {
  cleanup();
  read.pulls = undefined;
  read.error = null;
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

const TITLE = "Webhook retry with exponential backoff";
const FILTER_PLACEHOLDER = "Filter pull requests…";
const HIDDEN_NOTE = "Pull requests will show again once GitHub access works.";
const STORED = [pr(455, TITLE, "needs_review")];
const refused = (problem: RepoAccessProblem) =>
  new ApiError("refused", 424, "repo_access_problem", problem);
const NO_ACCESS: RepoAccessProblem = { code: "no_access", source: "pr_sync", at: "2026-11-28T10:00:00.000Z" };

function view() {
  return (
    <NextIntlClientProvider locale="en" messages={{ prReview: messages }}>
      <PullsView />
    </NextIntlClientProvider>
  );
}

describe("PullsView", () => {
  it("lists the pull requests and their counts when the read works, without a banner", () => {
    read.pulls = STORED;
    render(view());

    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText("1 open · 1 need review")).toBeInTheDocument();
    expect(screen.getByPlaceholderText(FILTER_PLACEHOLDER)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  it("shows only the banner when the read is refused, even with the last list still cached", () => {
    read.pulls = STORED;
    read.error = refused(NO_ACCESS);
    render(view());

    expect(
      screen.getByRole("heading", { name: `DevDigest can’t read ${REPO.full_name} on GitHub` }),
    ).toBeInTheDocument();
    expect(screen.getByText(HIDDEN_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(screen.queryByText(/open · .* need review/)).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(FILTER_PLACEHOLDER)).not.toBeInTheDocument();
  });

  it("shows a load error, not the banner, for any other failed read", () => {
    read.error = new ApiError("down", 500);
    render(view());

    expect(screen.getByText("down")).toBeInTheDocument();
    expect(screen.queryByText(HIDDEN_NOTE)).not.toBeInTheDocument();
  });

  it("swaps the banner and the list in one render, as each read answers", () => {
    read.pulls = STORED;
    read.error = refused(NO_ACCESS);
    const { rerender } = render(view());
    expect(screen.getByRole("button", { name: "Retry" })).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();

    read.error = null;
    rerender(view());
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
    expect(screen.getByText(TITLE)).toBeInTheDocument();

    read.error = refused({ ...NO_ACCESS, code: "auth_failed" });
    rerender(view());
    expect(screen.getByRole("heading", { name: "GitHub rejected the token" })).toBeInTheDocument();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
  });
});
