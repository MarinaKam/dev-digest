import type { FindingRecord, PrFile, ReviewRecord, SmartDiff } from "@devdigest/shared";
import type { DiffGroup } from "@/components/diff-viewer";

/**
 * Map the server's groups onto the PR's own files. Inside a group the files
 * follow their index in `files` (the GitHub order); a path the PR does not
 * have is skipped, and a PR file the response lacks is appended to `core`.
 */
export function toViewerGroups(smartDiff: SmartDiff, files: readonly PrFile[]): DiffGroup[] {
  const byPath = new Map(files.map((file, i) => [file.path, { file, i }]));
  const placed = new Set<string>();
  const groups: DiffGroup[] = smartDiff.groups.map((group) => {
    const known = group.files.filter((f) => byPath.has(f.path));
    for (const f of known) placed.add(f.path);
    const ordered = known
      .map((f) => byPath.get(f.path))
      .filter((entry): entry is { file: PrFile; i: number } => entry !== undefined)
      .sort((a, b) => a.i - b.i)
      .map((entry) => entry.file);
    return {
      role: group.role,
      files: ordered,
      flaggedCount: known.filter((f) => f.finding_lines.length > 0).length,
    };
  });
  const missing = files.filter((file) => !placed.has(file.path));
  if (missing.length === 0) return groups;
  return groups.map((group) =>
    group.role === "core" ? { ...group, files: [...group.files, ...missing] } : group,
  );
}

/** Paths of the files that have non-dismissed findings (server `finding_lines`). */
export function flaggedPaths(smartDiff: SmartDiff | undefined): Set<string> {
  const paths = new Set<string>();
  for (const group of smartDiff?.groups ?? []) {
    for (const f of group.files) if (f.finding_lines.length > 0) paths.add(f.path);
  }
  return paths;
}

/** The current findings grouped by the file they point at. */
export function findingsByPath(findings: readonly FindingRecord[]): Map<string, FindingRecord[]> {
  const byPath = new Map<string, FindingRecord[]>();
  for (const f of findings) {
    const list = byPath.get(f.file) ?? [];
    list.push(f);
    byPath.set(f.file, list);
  }
  return byPath;
}

export function diffTotals(files: readonly PrFile[]): {
  count: number;
  additions: number;
  deletions: number;
} {
  return {
    count: files.length,
    additions: files.reduce((sum, f) => sum + f.additions, 0),
    deletions: files.reduce((sum, f) => sum + f.deletions, 0),
  };
}

/** True once some review run (not an auxiliary kind) has produced a result. */
export function hasReview(reviews: readonly ReviewRecord[] | undefined): boolean {
  return (reviews ?? []).some((review) => review.kind === "review");
}

/**
 * The diff target from the URL: only a `file` that is one of the changed paths
 * counts, a `line` that is not a whole number >= 1 becomes `null`, and `sev` is
 * kept only when it is `high`, `medium` or `low`.
 */
export function parseDiffTarget(
  file: string | null,
  line: string | null,
  files: readonly PrFile[],
  sev?: string | null,
  end?: string | null,
): { path: string; line: number | null; end: number | null; tone: "high" | "medium" | "low" | null } | undefined {
  if (!file || !files.some((f) => f.path === file)) return undefined;
  const n = line !== null && /^\d+$/.test(line) ? Number(line) : 0;
  const tone = sev === "high" || sev === "medium" || sev === "low" ? sev : null;
  const start = Number.isSafeInteger(n) && n >= 1 ? n : null;
  const e = end != null && /^\d+$/.test(end) ? Number(end) : 0;
  return { path: file, line: start, end: start !== null && Number.isSafeInteger(e) && e >= start ? e : null, tone };
}
