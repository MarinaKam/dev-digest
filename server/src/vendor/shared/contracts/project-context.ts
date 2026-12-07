import { z } from 'zod';

/**
 * Project Context: the repo's own documents (specs, docs, insights) that can be
 * listed, edited and attached to an agent or a skill so they reach the review
 * prompt. API JSON is snake_case.
 */

/** Which kind of document a path is, derived from its folder. */
export const ContextDocKind = z.enum(['specs', 'docs', 'insights']);
export type ContextDocKind = z.infer<typeof ContextDocKind>;

/** One document of the repo clone. `path` is repo-relative with posix separators. */
export const ContextDoc = z.object({
  path: z.string(),
  kind: ContextDocKind,
  size_bytes: z.number().int().nonnegative(),
  /** Estimate of the whole text. */
  tokens: z.number().int().nonnegative(),
  /** Agents whose own attachment list holds the path. */
  used_by_agents: z.number().int().nonnegative(),
});
export type ContextDoc = z.infer<typeof ContextDoc>;

/** GET /repos/:repoId/context. */
export const ProjectContextList = z.object({
  state: z.enum(['ok', 'clone_missing']),
  /** The configured context globs. */
  globs: z.array(z.string()),
  /** Sorted by path. */
  docs: z.array(ContextDoc),
  /** True when the listing cap was reached. */
  limited: z.boolean(),
  /** Sum of `tokens` over `docs`. */
  total_tokens: z.number().int().nonnegative(),
});
export type ProjectContextList = z.infer<typeof ProjectContextList>;

/** GET /repos/:repoId/context/file. */
export const ContextDocContent = ContextDoc.extend({ content: z.string() });
export type ContextDocContent = z.infer<typeof ContextDocContent>;

/** Query of GET /repos/:repoId/context/file. */
export const ContextDocQuery = z.object({ path: z.string() });
export type ContextDocQuery = z.infer<typeof ContextDocQuery>;

/** Body of PUT /repos/:repoId/context/file. Path rules are checked by the service. */
export const SaveContextDocInput = z.object({
  path: z.string(),
  content: z.string(),
});
export type SaveContextDocInput = z.infer<typeof SaveContextDocInput>;

/** Attached document paths of an agent or a skill, in stored order. */
export const ContextAttachments = z.object({ paths: z.array(z.string()) });
export type ContextAttachments = z.infer<typeof ContextAttachments>;

/** Body of PUT /agents/:id/context and /skills/:id/context. Shape only. */
export const SetContextAttachmentsInput = z.object({ paths: z.array(z.string()) });
export type SetContextAttachmentsInput = z.infer<typeof SetContextAttachmentsInput>;

/** GET/PUT /agents/:id/context: own list plus the paths inherited from enabled linked skills. */
export const AgentContextAttachments = ContextAttachments.extend({
  inherited: z.array(z.object({ path: z.string(), skill: z.string() })),
});
export type AgentContextAttachments = z.infer<typeof AgentContextAttachments>;
