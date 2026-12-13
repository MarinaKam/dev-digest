import { describe, it, expect } from "vitest";
import type { RepoCloneStatus } from "@devdigest/shared";
import { makeRepo } from "@/test/fixtures/repos";
import { isCloneInFlight, reposRefetchInterval } from "./repos";

describe("reposRefetchInterval", () => {
  const repo = (clone_status: RepoCloneStatus) => makeRepo({ clone_status });

  it.each([["pending"], ["cloning"]] as const)("polls while a clone is %s", (status) => {
    expect(reposRefetchInterval([repo("ready"), repo(status)])).toBe(3_000);
  });

  it.each([[undefined], [[]], [[repo("ready"), repo("failed"), repo("none")]]])(
    "does not poll when no clone is in flight (%j)",
    (repos) => {
      expect(reposRefetchInterval(repos)).toBe(false);
    },
  );
});

describe("isCloneInFlight", () => {
  it.each([
    ["pending", true],
    ["cloning", true],
    ["ready", false],
    ["failed", false],
    ["none", false],
    [null, false],
  ] as const)("is %s → %s", (status, inFlight) => {
    expect(isCloneInFlight(status)).toBe(inFlight);
  });
});
