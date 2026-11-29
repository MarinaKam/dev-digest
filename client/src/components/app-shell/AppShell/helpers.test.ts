import { describe, it, expect } from "vitest";
import { activeKeyFor, followsActiveRepo, shortcutFor } from "./helpers";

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
