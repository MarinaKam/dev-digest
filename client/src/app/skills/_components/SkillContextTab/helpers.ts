import type { ContextDoc } from "@devdigest/shared";

/** Estimated tokens of the attached documents that exist in the repository. */
export function attachedTokens(docs: readonly ContextDoc[], paths: readonly string[]): number {
  const tokens = new Map(docs.map((doc) => [doc.path, doc.tokens]));
  return [...new Set(paths)].reduce((sum, path) => sum + (tokens.get(path) ?? 0), 0);
}

/** The text of the "Serializes as" box: the heading, then one attached path per line (D4). */
export function serializedContext(paths: readonly string[]): string {
  return ["## Project context", ...paths].join("\n");
}
