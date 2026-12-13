import type { Risk } from "@devdigest/shared";
import { usePullDetail } from "@/lib/hooks/pulls";
import { useQueryParams } from "@/lib/query-params";

/**
 * Opens a file of the PR in the Files changed tab (`?tab=diff&file=…&line=…[&end=…][&sev=…]`,
 * one URL update). Returns false and leaves the URL alone when the path is not
 * among the PR's changed files (a blast-only file); the caller shows the note.
 */
export function useBriefNavigation(prId: string) {
  const { data: pr } = usePullDetail(prId);
  const { setMany } = useQueryParams();

  return (file: string, line: number | null, severity?: Risk["severity"], end?: number | null): boolean => {
    if (!pr?.files.some((f) => f.path === file)) return false;
    setMany({ tab: "diff", file, line: line == null ? null : String(line), end: end == null ? null : String(end), sev: severity ?? null });
    return true;
  };
}
