/** Pure helpers for AppShell. */

import type { RepoSummary } from "@devdigest/ui";
import type { Repo, RepoAccessCode } from "@devdigest/shared";
import { pullsAccessProblem } from "@/lib/hooks/pulls";

/**
 * Map a lib `Repo` to the `RepoSummary` shape the AppFrame shell context expects.
 * `accessLabel` words the short warning shown when GitHub cannot be reached for
 * the repo (spec 005).
 */
export function toShellRepo(r: Repo, accessLabel: (code: RepoAccessCode) => string): RepoSummary {
  return {
    id: r.id,
    full_name: r.full_name,
    default_branch: r.default_branch,
    syncedLabel: r.last_polled_at ? "synced" : "not synced",
    ...(r.access_problem ? { warning: accessLabel(r.access_problem.code) } : {}),
  };
}

/**
 * The sidebar "Pull Requests" badge: how many PRs still need review, or
 * undefined to hide it. Hidden when GitHub refused the PR-list read, because
 * the page hides the list then (spec 005, rule 8); the query still holds the
 * last list in `pulls`, so the error decides.
 */
export function needsReviewBadge(
  pulls: readonly { status: string }[] | undefined,
  pullsError: unknown,
): number | undefined {
  if (pullsAccessProblem(pullsError)) return undefined;
  return pulls?.filter((p) => p.status === "needs_review").length || undefined;
}

/** Whether an event target is a text-entry element (guards typing-aware shortcuts). */
export function isTextInput(el: EventTarget | null): boolean {
  const node = el as HTMLElement | null;
  return (
    !!node &&
    (node.tagName === "INPUT" || node.tagName === "TEXTAREA" || node.isContentEditable)
  );
}

/**
 * Pages that work on the active repo without a repo id in their URL
 * (Conventions, as in the design). Switching the repo keeps the user there.
 */
export function followsActiveRepo(pathname: string): boolean {
  return pathname === "/conventions" || pathname.startsWith("/conventions/");
}

/** Derive the active sidebar key from the current pathname. */
export function activeKeyFor(pathname: string): string {
  if (pathname.startsWith("/settings")) return "settings";
  if (pathname.includes("/multi-agent")) return "multi-agent";
  if (pathname.includes("/onboarding")) return "onboarding-tour";
  if (pathname.includes("/context")) return "context";
  if (pathname.includes("/conventions")) return "conventions";
  if (pathname.includes("/pulls")) return "pulls";
  if (pathname.startsWith("/skills")) return "skills";
  if (pathname.startsWith("/agents")) return "agents";
  if (pathname.startsWith("/eval")) return "eval";
  if (pathname.startsWith("/memory")) return "memory";
  if (pathname.startsWith("/agent-performance")) return "agent-performance";
  if (pathname.startsWith("/ci-runs")) return "ci-runs";
  return "";
}
