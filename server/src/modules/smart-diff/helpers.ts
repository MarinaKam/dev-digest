import type { SmartDiff, SmartDiffFile, SmartDiffRole } from '@devdigest/shared';
import { ROLE_ORDER, ROLE_PATTERNS, RULE_ORDER } from './constants.js';
import type { FindingLine, SmartDiffSourceFile } from './types.js';

/** `\` becomes `/` and a leading `./` is stripped. */
export function normalizePath(path: string): string {
  const slashed = path.replace(/\\/g, '/');
  return slashed.startsWith('./') ? slashed.slice(2) : slashed;
}

/** Role of a file: first matching rule in `RULE_ORDER`, otherwise `core`. */
export function classifyFile(path: string): SmartDiffRole {
  const normalized = normalizePath(path);
  for (const role of RULE_ORDER) {
    if (ROLE_PATTERNS[role].some((pattern) => pattern.test(normalized))) return role;
  }
  return 'core';
}

/** Sorted, unique line numbers per (normalised) file path. */
export function findingLinesByPath(lines: FindingLine[]): Map<string, number[]> {
  const byPath = new Map<string, Set<number>>();
  for (const { file, startLine } of lines) {
    const key = normalizePath(file);
    const set = byPath.get(key) ?? new Set<number>();
    set.add(startLine);
    byPath.set(key, set);
  }
  const sorted = new Map<string, number[]>();
  for (const [key, set] of byPath) sorted.set(key, [...set].sort((a, b) => a - b));
  return sorted;
}

/**
 * Groups files by role: all five groups in `ROLE_ORDER`, input order kept
 * inside each group. No model call, so `too_big` is always false.
 */
export function buildSmartDiff(
  files: SmartDiffSourceFile[],
  linesByPath: Map<string, number[]>,
): SmartDiff {
  const groups = ROLE_ORDER.map((role) => ({ role, files: [] as SmartDiffFile[] }));
  const byRole = new Map(groups.map((group) => [group.role, group]));
  let totalLines = 0;

  for (const file of files) {
    totalLines += file.additions + file.deletions;
    byRole.get(classifyFile(file.path))?.files.push({
      path: file.path,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: linesByPath.get(normalizePath(file.path)) ?? [],
    });
  }

  return {
    groups,
    split_suggestion: { too_big: false, total_lines: totalLines, proposed_splits: [] },
  };
}
