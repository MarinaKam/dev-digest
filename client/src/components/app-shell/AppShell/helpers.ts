/** Pure helpers for AppShell. */

import { NAV, SETTINGS_ITEM, resolveHref, type RepoSummary } from "@devdigest/ui";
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
  // Only the repo's tour page; the add-repo page `/onboarding` has no sidebar key.
  if (/^\/repos\/[^/]+\/onboarding(\/|$)/.test(pathname)) return "onboarding-tour";
  if (pathname.includes("/context")) return "context";
  if (pathname.includes("/conventions")) return "conventions";
  if (pathname.includes("/pulls")) return "pulls";
  if (pathname.startsWith("/skills")) return "skills";
  if (pathname.startsWith("/agents")) return "agents";
  if (pathname.startsWith("/eval")) return "eval";
  if (pathname.startsWith("/memory")) return "memory";
  if (pathname.startsWith("/agent-performance")) return "agent-performance";
  if (pathname === "/ci" || pathname.startsWith("/ci-runs")) return "ci-runs";
  return "";
}

/** What a key press asks the shell to do. `go` with a null href: a `g` sequence that matched no section. */
export type ShortcutAction =
  | { type: "palette" }
  | { type: "help" }
  | { type: "gPrefix" }
  | { type: "go"; href: string | null }
  | null;

/**
 * The global shortcut for one key press: Cmd/Ctrl+K opens the palette (also
 * while typing), `?` opens help, `g` starts a sequence and the key after it
 * names a section. `gPending` is whether a `g` was pressed just before.
 */
export function shortcutFor(
  e: Pick<KeyboardEvent, "key" | "metaKey" | "ctrlKey" | "target">,
  gPending: boolean,
  repoId: string | null,
): ShortcutAction {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") return { type: "palette" };
  if (isTextInput(e.target)) return null;
  if (e.key === "?") return { type: "help" };
  if (e.key === "g") return { type: "gPrefix" };
  if (!gPending) return null;
  return { type: "go", href: sectionHref(e.key, repoId) };
}

/** The page a `g`-then-key sequence opens, or null for a key that names no section. */
function sectionHref(key: string, repoId: string | null): string | null {
  const target = NAV.flatMap((g) => g.items).find((it) => it.gKey === key);
  if (target) return resolveHref(target.href, repoId);
  return key === SETTINGS_ITEM.gKey ? SETTINGS_ITEM.href : null;
}
