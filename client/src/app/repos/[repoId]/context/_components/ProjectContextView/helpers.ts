import type { ContextDoc } from "@devdigest/shared";

/** Documents whose path contains the query, case-insensitively. */
export function filterDocs(docs: readonly ContextDoc[], query: string): ContextDoc[] {
  const q = query.trim().toLowerCase();
  return q ? docs.filter((doc) => doc.path.toLowerCase().includes(q)) : [...docs];
}
