import { describe, it, expect } from "vitest";
import type { Repo } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { makeRepoAccessRefusal } from "@/test/fixtures/api-errors";
import { makePull } from "@/test/fixtures/pulls";
import { makeRepo, makeRepoAccessProblem } from "@/test/fixtures/repos";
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


const REPO: Repo = makeRepo({ name: "private", full_name: "acme/private", clone_status: "failed" });

const label = (code: string) => `label:${code}`;

describe("toShellRepo", () => {
  it("carries a short warning label when GitHub cannot be reached for the repo", () => {
    const shell = toShellRepo(
      makeRepo({ ...REPO, access_problem: makeRepoAccessProblem({ source: "clone" }) }),
      label,
    );
    expect(shell.warning).toBe("label:no_access");
  });

  it("has no warning when the repo is fine", () => {
    expect(toShellRepo(makeRepo({ ...REPO, clone_status: "ready" }), label).warning).toBeUndefined();
  });
});

describe("needsReviewBadge", () => {
  const pulls = [
    makePull({ number: 1, status: "needs_review" }),
    makePull({ number: 2, status: "reviewed" }),
    makePull({ number: 3, status: "needs_review" }),
  ];
  const refused = makeRepoAccessRefusal();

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
    expect(needsReviewBadge([makePull({ status: "reviewed" })], null)).toBeUndefined();
    expect(needsReviewBadge(undefined, null)).toBeUndefined();
  });
});
