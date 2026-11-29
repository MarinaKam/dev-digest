import { describe, it, expect } from "vitest";
import type { Repo } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { activeKeyFor, followsActiveRepo, needsReviewBadge, toShellRepo } from "./helpers";

describe("followsActiveRepo", () => {
  it("is true only for pages without a repo id in the URL that use the active repo", () => {
    expect(followsActiveRepo("/conventions")).toBe(true);
    expect(followsActiveRepo("/conventions/anything")).toBe(true);
    expect(followsActiveRepo("/repos/r1/pulls")).toBe(false);
    expect(followsActiveRepo("/skills")).toBe(false);
    expect(followsActiveRepo("/conventions-old")).toBe(false);
  });
});

describe("activeKeyFor", () => {
  it("highlights Conventions on /conventions", () => {
    expect(activeKeyFor("/conventions")).toBe("conventions");
  });
});


const REPO: Repo = {
  id: "repo-1",
  workspace_id: "ws-1",
  owner: "acme",
  name: "private",
  full_name: "acme/private",
  default_branch: "main",
  clone_path: null,
  last_polled_at: null,
  created_by: null,
  clone_status: "failed",
  access_problem: null,
};

const label = (code: string) => `label:${code}`;

describe("toShellRepo", () => {
  it("carries a short warning label when GitHub cannot be reached for the repo", () => {
    const shell = toShellRepo(
      { ...REPO, access_problem: { code: "no_access", source: "clone", at: "2026-11-28T10:00:00.000Z" } },
      label,
    );
    expect(shell.warning).toBe("label:no_access");
  });

  it("has no warning when the repo is fine", () => {
    expect(toShellRepo({ ...REPO, clone_status: "ready" }, label).warning).toBeUndefined();
  });
});

describe("needsReviewBadge", () => {
  const pulls = [{ status: "needs_review" }, { status: "reviewed" }, { status: "needs_review" }];
  const refused = new ApiError("refused", 424, "repo_access_problem", {
    code: "no_access",
    source: "pr_sync",
    at: "2026-11-28T10:00:00.000Z",
  });

  it("counts the pull requests that need review", () => {
    expect(needsReviewBadge(pulls, null)).toBe(2);
  });

  it("hides the badge when the PR-list read was refused, as the list is hidden then", () => {
    expect(needsReviewBadge(pulls, refused)).toBeUndefined();
  });

  it("keeps the badge through another failed read, as the list is still shown", () => {
    expect(needsReviewBadge(pulls, new ApiError("down", 500))).toBe(2);
  });

  it("hides the badge when nothing needs review or nothing is loaded", () => {
    expect(needsReviewBadge([{ status: "reviewed" }], null)).toBeUndefined();
    expect(needsReviewBadge(undefined, null)).toBeUndefined();
  });
});
