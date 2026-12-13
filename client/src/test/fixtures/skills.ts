/**
 * Test fixtures for the skill DTOs: one skill of `GET /skills` (`Skill`) and
 * one link of `GET /agents/:id/skills` (`AgentSkillLink`), each parsed with
 * its shared Zod contract.
 */
import { AgentSkillLink, Skill } from "@devdigest/shared";

export function makeSkill(overrides: Partial<Skill> = {}): Skill {
  return Skill.strict().parse({
    id: "0f8e2c4a-6b1d-4e3f-9a7c-5d2b8e1f3a6c",
    name: "edge-case-coverage",
    description: "Checks that edge cases are tested.",
    type: "rubric",
    source: "manual",
    body: "# edge-case-coverage\n\nFlag untested edge cases.",
    enabled: true,
    version: 1,
    evidence_files: null,
    injection_flags: [],
    used_by: [],
    created_at: "2026-11-28T10:00:00.000Z",
    ...overrides,
  });
}

export function makeAgentSkillLink(overrides: Partial<AgentSkillLink> = {}): AgentSkillLink {
  return AgentSkillLink.strict().parse({
    agent_id: "6ec0bd7f-11c0-43da-975e-2a8ad9ebae0b",
    skill_id: "0f8e2c4a-6b1d-4e3f-9a7c-5d2b8e1f3a6c",
    order: 0,
    ...overrides,
  });
}
