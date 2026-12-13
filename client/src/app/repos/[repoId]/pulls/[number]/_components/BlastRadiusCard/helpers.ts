import type { BlastRadius } from "@devdigest/shared";
import { githubBlobUrl } from "@/lib/github-urls";
import type { LinkFor } from "./BlastTree";

export type BlastView = "tree" | "graph";

export function parseView(value: string | null): BlastView {
  return value === "graph" ? "graph" : "tree";
}

/** Sum of the callers of every changed symbol. */
export function totalCallers(blast: BlastRadius): number {
  return blast.downstream.reduce((sum, d) => sum + d.callers.length, 0);
}

/** The "no downstream callers" text is only true for a complete index (P1.6, D4). */
export function showNoDownstream(blast: BlastRadius): boolean {
  return !blast.degraded && blast.index_status === "full" && totalCallers(blast) === 0;
}

/** GitHub line links pinned to the indexed commit (D11); `undefined` without a repo or sha. */
export function linkFactory(
  repoFullName: string | null | undefined,
  indexedSha: string | null,
  headSha: string | null | undefined,
): LinkFor {
  const sha = indexedSha ?? headSha;
  return (file, line) => (repoFullName && sha ? githubBlobUrl(repoFullName, sha, file, line) : undefined);
}
