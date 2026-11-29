import { describe, it, expect } from "vitest";
import type { Repo } from "@devdigest/shared";
import { activeKeyFor, followsActiveRepo, toShellRepo } from "./helpers";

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
