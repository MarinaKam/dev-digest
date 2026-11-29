import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook } from "@testing-library/react";
import type { AgentSkillLink, Skill } from "@devdigest/shared";
import { makeAgentSkillLink, makeSkill } from "@/test/fixtures/skills";

const hooks = vi.hoisted(() => ({
  mutate: vi.fn(),
  pending: false,
  skills: [] as Skill[] | undefined,
  links: [] as AgentSkillLink[] | undefined,
  skillsError: false,
  linksError: false,
  params: {} as Record<string, string>,
  setParam: vi.fn(),
  refetchSkills: vi.fn(),
  refetchLinks: vi.fn(),
}));

vi.mock("@/lib/query-params", () => ({
  useQueryParams: () => ({ get: (key: string) => hooks.params[key] ?? null, set: hooks.setParam }),
}));
vi.mock("@/lib/hooks/skills", () => ({
  useSkills: () => ({ data: hooks.skills, isLoading: false, isError: hooks.skillsError, refetch: hooks.refetchSkills }),
  useAgentSkillLinks: () => ({ data: hooks.links, isLoading: true, isError: hooks.linksError, refetch: hooks.refetchLinks }),
  useSetAgentSkills: () => ({ mutate: hooks.mutate, isPending: hooks.pending, isError: false }),
}));

import { useSkillLinks } from "./useSkillLinks";

const skill = (id: string, enabled = true) => makeSkill({ id, name: `skill-${id}`, enabled });
const link = (skill_id: string, order: number) => makeAgentSkillLink({ agent_id: "ag1", skill_id, order });

beforeEach(() => {
  vi.clearAllMocks();
  hooks.pending = false;
  hooks.skillsError = false;
  hooks.linksError = false;
  hooks.params = {};
  hooks.skills = [skill("c"), skill("a"), skill("b", false)];
  // "gone" has no skill: it is neither shown, moved nor sent.
  hooks.links = [link("b", 0), link("gone", 1), link("a", 2)];
});

describe("useSkillLinks", () => {
  it("orders linked skills first, drops a link without a skill, and counts the enabled ones", () => {
    const { result } = renderHook(() => useSkillLinks("ag1"));
    expect(result.current.linkedIds).toEqual(["b", "a"]);
    expect(result.current.visible.map((r) => r.skill.id)).toEqual(["b", "a", "c"]);
    expect(result.current.enabledLinked).toBe(1);
    expect(result.current.loading).toBe(true);
  });

  it("links and unlinks by sending the full ordered list", () => {
    const { result } = renderHook(() => useSkillLinks("ag1"));
    result.current.toggle("c", true);
    result.current.toggle("b", false);
    expect(hooks.mutate.mock.calls.map(([v]) => v.skillIds)).toEqual([["b", "a", "c"], ["a"]]);
  });

  it("moves within range only, and sends nothing while a change is being saved", () => {
    const { result, rerender } = renderHook(() => useSkillLinks("ag1"));
    result.current.move(1, 0);
    result.current.move(0, 5);
    result.current.move(0, 0);
    expect(hooks.mutate).toHaveBeenCalledTimes(1);
    expect(hooks.mutate).toHaveBeenCalledWith({ agentId: "ag1", skillIds: ["a", "b"] });
    hooks.pending = true;
    rerender();
    result.current.toggle("c", true);
    expect(hooks.mutate).toHaveBeenCalledTimes(1);
  });

  it("filters by the URL query and clears the parameter for an empty filter", () => {
    hooks.params = { skillsQ: "skill-a" };
    const { result } = renderHook(() => useSkillLinks("ag1"));
    expect(result.current.visible.map((r) => r.skill.id)).toEqual(["a"]);
    result.current.setQuery("");
    expect(hooks.setParam).toHaveBeenCalledWith("skillsQ", null);
  });

  it.each([
    // Without skills nothing is shown; without links every skill is shown unlinked.
    ["the skills", "skillsError", "skills", []],
    ["the links", "linksError", "links", ["a", "b", "c"]],
  ] as const)("reports a failed load when %s cannot be read, with no links from it", (_what, flag, data, shown) => {
    hooks[flag] = true;
    hooks[data] = undefined;
    const { result } = renderHook(() => useSkillLinks("ag1"));
    expect(result.current.loadFailed).toBe(true);
    expect(result.current.linkedIds).toEqual([]);
    expect(result.current.visible.map((r) => r.skill.id)).toEqual(shown);
  });

  it("does not report a failed load when both lists are read", () => {
    const { result } = renderHook(() => useSkillLinks("ag1"));
    expect(result.current.loadFailed).toBe(false);
  });

  it("retry refetches both lists", () => {
    const { result } = renderHook(() => useSkillLinks("ag1"));
    result.current.retry();
    expect(hooks.refetchSkills).toHaveBeenCalled();
    expect(hooks.refetchLinks).toHaveBeenCalled();
  });
});
