import { describe, expect, it } from "vitest";
import { kindIcon } from "./helpers";

describe("kindIcon", () => {
  it.each([
    ["security", "x", "Shield"],
    ["other", "Hardcoded token", "Shield"],
    ["dependency", "x", "Boxes"],
    ["other", "New ioredis client", "Boxes"],
    ["performance", "x", "Zap"],
    ["other", "N+1 query", "Zap"],
    ["data", "x", "Database"],
    ["api", "x", "AlertOctagon"],
    ["deps", "x", "Boxes"],
    ["perf", "x", "Zap"],
    ["db_migration", "x", "Database"],
    ["breaking_api", "x", "AlertOctagon"],
    ["other", "x", "AlertTriangle"],
    ["test", "x", "FlaskConical"],
    ["docs", "x", "FileText"],
    ["config", "x", "Settings"],
    ["regression", "x", "Bug"],
    ["weird", "Odd one", "AlertTriangle"],
  ])("%s / %s -> %s", (kind, title, icon) => {
    expect(kindIcon(kind, title)).toBe(icon);
  });

  it("first match wins (security before performance)", () => {
    expect(kindIcon("security", "slow auth query")).toBe("Shield");
  });

  it.each(["constructor", "toString", "__proto__", "hasOwnProperty"])(
    "an inherited object key as kind (%s) falls back to the warning icon",
    (kind) => {
      expect(kindIcon(kind, "Untitled")).toBe("AlertTriangle");
    },
  );
});
