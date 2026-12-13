import { describe, it, expect } from "vitest";
import { NAV } from "@devdigest/ui";
import type { Repo } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { makeRepoAccessRefusal } from "@/test/fixtures/api-errors";
import { makePull } from "@/test/fixtures/pulls";
import { makeRepo, makeRepoAccessProblem } from "@/test/fixtures/repos";
import { activeKeyFor, followsActiveRepo, needsReviewBadge, shortcutFor, toShellRepo } from "./helpers";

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

  it("highlights Onboarding Tour on the repo tour page, not on the add-repo page", () => {
    expect(activeKeyFor("/repos/r1/onboarding")).toBe("onboarding-tour");
    expect(activeKeyFor("/repos/r1/onboarding/anything")).toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).not.toBe("onboarding-tour");
    expect(activeKeyFor("/onboarding")).toBe("");
  });
});

describe("WORKSPACE nav order", () => {
  it("lists Pull Requests, Onboarding Tour, Project Context", () => {
    const workspace = NAV.find((g) => g.section === "WORKSPACE");
    expect(workspace?.items.map((i) => i.label)).toEqual(["Pull Requests", "Onboarding Tour", "Project Context"]);
    expect(workspace?.items[1]?.href).toBe("/repos/:repoId/onboarding");
  });
});

describe("shortcutFor", () => {
  const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
    ({ key: k, metaKey: false, ctrlKey: false, target: null, ...extra }) as KeyboardEvent;
  const input = document.createElement("input");

  it("opens the palette on Cmd/Ctrl+K, also while typing", () => {
    expect(shortcutFor(key("k", { metaKey: true }), false, null)).toEqual({ type: "palette" });
    expect(shortcutFor(key("K", { ctrlKey: true, target: input }), false, null)).toEqual({ type: "palette" });
  });

  it("ignores every other key while typing", () => {
    expect(shortcutFor(key("?", { target: input }), false, null)).toBeNull();
    expect(shortcutFor(key("p", { target: input }), true, "r1")).toBeNull();
  });

  it("opens help on ? and starts a sequence on g", () => {
    expect(shortcutFor(key("?"), false, null)).toEqual({ type: "help" });
    expect(shortcutFor(key("g"), true, null)).toEqual({ type: "gPrefix" });
  });

  it("after g, names the section of the key, with the repo id filled in", () => {
    expect(shortcutFor(key("p"), true, "r1")).toEqual({ type: "go", href: "/repos/r1/pulls" });
    expect(shortcutFor(key("s"), true, "r1")).toEqual({ type: "go", href: "/skills" });
    expect(shortcutFor(key(","), true, null)).toEqual({ type: "go", href: "/settings/api-keys" });
    expect(shortcutFor(key("z"), true, null)).toEqual({ type: "go", href: null });
  });

  it("a section key without a g before it does nothing", () => {
    expect(shortcutFor(key("p"), false, "r1")).toBeNull();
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
