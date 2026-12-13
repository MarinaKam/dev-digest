import { describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { SKILL_BODY_MAX, SKILL_DESCRIPTION_MAX } from "../../../constants";
import { ERROR_RULE, ROUTE_RULE } from "../../test-utils";
import { useConventionsSkillForm } from "./useConventionsSkillForm";

function setup() {
  return renderHook(() => useConventionsSkillForm([ROUTE_RULE, ERROR_RULE], "payments-api"));
}

describe("useConventionsSkillForm", () => {
  it("checks every convention at first and builds the draft from them", () => {
    const { result } = setup();
    expect(result.current.selected.map((c) => c.id)).toEqual(["c1", "c2"]);
    expect(result.current.name).toBe("payments-api-conventions");
    expect(result.current.valid).toBe(true);
    expect(result.current.input).toMatchObject({ convention_ids: ["c1", "c2"], enabled: true });
  });

  it("follows the selection: one convention is named after its rule", () => {
    const { result } = setup();
    act(() => result.current.toggle("c2", false));
    expect(result.current.selected.map((c) => c.id)).toEqual(["c1"]);
    expect(result.current.description).toBe(ROUTE_RULE.rule);
  });

  it("keeps an edited field when the selection changes", () => {
    const { result } = setup();
    act(() => result.current.setDescription("My own description"));
    act(() => result.current.toggle("c2", false));
    expect(result.current.description).toBe("My own description");
  });

  it("puts the typed name in the body's title until the body is edited", () => {
    const { result } = setup();
    act(() => result.current.setName("house-rules"));
    expect(result.current.body.startsWith("# house-rules")).toBe(true);
    act(() => result.current.setBody("custom body"));
    act(() => result.current.setName("other-name"));
    expect(result.current.body).toBe("custom body");
  });

  it("is invalid with nothing checked, a bad name, or a body over the limit", () => {
    const { result } = setup();
    act(() => result.current.setName("Bad Name"));
    expect(result.current.nameOk).toBe(false);
    expect(result.current.valid).toBe(false);
    act(() => result.current.setName("ok-name"));
    act(() => result.current.setBody("x".repeat(SKILL_BODY_MAX + 1)));
    expect(result.current.bodyOk).toBe(false);
    act(() => result.current.setBody("fine"));
    act(() => result.current.toggle("c1", false));
    act(() => result.current.toggle("c2", false));
    expect(result.current.valid).toBe(false);
  });

  it("is invalid with an empty or blank description, valid again once one is typed", () => {
    const { result } = setup();
    act(() => result.current.setDescription(""));
    expect(result.current.valid).toBe(false);
    act(() => result.current.setDescription("   "));
    expect(result.current.valid).toBe(false);
    act(() => result.current.setDescription("Route conventions"));
    expect(result.current.valid).toBe(true);
  });

  it("accepts a description of exactly the limit and rejects one character more", () => {
    const { result } = setup();
    act(() => result.current.setDescription("d".repeat(SKILL_DESCRIPTION_MAX)));
    expect(result.current.valid).toBe(true);
    act(() => result.current.setDescription("d".repeat(SKILL_DESCRIPTION_MAX + 1)));
    expect(result.current.valid).toBe(false);
  });

  it("trims description and body in the request and carries the enabled switch", () => {
    const { result } = setup();
    act(() => result.current.setDescription("  d  "));
    act(() => result.current.setBody("  b  "));
    act(() => result.current.setEnabled(false));
    expect(result.current.input).toMatchObject({ description: "d", body: "b", enabled: false });
  });
});
