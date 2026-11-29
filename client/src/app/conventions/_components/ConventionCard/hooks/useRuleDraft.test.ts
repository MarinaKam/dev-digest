import { describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { CONVENTION_RULE_MAX } from "../../../constants";
import { useRuleDraft } from "./useRuleDraft";

function setup(rule = "Use getContext") {
  const onRule = vi.fn();
  const hook = renderHook(() => useRuleDraft(rule, onRule));
  return { onRule, hook };
}

describe("useRuleDraft", () => {
  it("starts closed and opens with the current rule", () => {
    const { hook } = setup();
    expect(hook.result.current.draft).toBeNull();
    act(() => hook.result.current.edit());
    expect(hook.result.current.draft).toBe("Use getContext");
    expect(hook.result.current.canSave).toBe(false);
  });

  it("saves a changed rule trimmed and closes the editor", () => {
    const { hook, onRule } = setup();
    act(() => hook.result.current.edit());
    act(() => hook.result.current.change("  Use getContext everywhere  "));
    expect(hook.result.current.canSave).toBe(true);
    act(() => hook.result.current.save());
    expect(onRule).toHaveBeenCalledWith("Use getContext everywhere");
    expect(hook.result.current.draft).toBeNull();
  });

  it("does not save an empty, unchanged or too long rule, but still closes", () => {
    for (const text of ["   ", "Use getContext", "x".repeat(CONVENTION_RULE_MAX + 1)]) {
      const { hook, onRule } = setup();
      act(() => hook.result.current.edit());
      act(() => hook.result.current.change(text));
      expect(hook.result.current.canSave).toBe(false);
      act(() => hook.result.current.save());
      expect(onRule).not.toHaveBeenCalled();
      expect(hook.result.current.draft).toBeNull();
    }
  });

  it("cancel closes without saving", () => {
    const { hook, onRule } = setup();
    act(() => hook.result.current.edit());
    act(() => hook.result.current.change("Other"));
    act(() => hook.result.current.cancel());
    expect(hook.result.current.draft).toBeNull();
    expect(onRule).not.toHaveBeenCalled();
  });
});
