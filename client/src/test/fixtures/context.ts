/**
 * Test fixtures for the Project Context DTOs, each parsed with its shared Zod
 * contract.
 */
import {
  AgentContextAttachments,
  ContextDoc,
  ContextDocContent,
  ProjectContextList,
} from "@devdigest/shared";

export function makeContextDoc(overrides: Partial<ContextDoc> = {}): ContextDoc {
  return ContextDoc.strict().parse({
    path: "specs/2026-12-06-project-context.md",
    kind: "specs",
    size_bytes: 4200,
    tokens: 1050,
    used_by_agents: 1,
    ...overrides,
  });
}

export function makeProjectContextList(overrides: Partial<ProjectContextList> = {}): ProjectContextList {
  const docs = overrides.docs ?? [
    makeContextDoc(),
    makeContextDoc({ path: "docs/architecture.md", kind: "docs", size_bytes: 2000, tokens: 500, used_by_agents: 0 }),
  ];
  return ProjectContextList.strict().parse({
    state: "ok",
    globs: ["**/{specs,docs,insights}/**/*.md"],
    limited: false,
    total_tokens: docs.reduce((sum, d) => sum + d.tokens, 0),
    ...overrides,
    docs,
  });
}

export function makeContextDocContent(overrides: Partial<ContextDocContent> = {}): ContextDocContent {
  return ContextDocContent.strict().parse({
    ...makeContextDoc(),
    content: "# Project context\n\nWhat the reviewers should know.",
    ...overrides,
  });
}

export function makeAgentContextAttachments(
  overrides: Partial<AgentContextAttachments> = {},
): AgentContextAttachments {
  return AgentContextAttachments.strict().parse({
    paths: ["specs/2026-12-06-project-context.md"],
    inherited: [{ path: "docs/architecture.md", skill: "edge-case-coverage" }],
    ...overrides,
  });
}
