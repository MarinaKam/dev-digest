import type { SmartDiffRole } from '@devdigest/shared';

/** Match order: the first role with a matching pattern wins. `core` is the fallback. */
export const RULE_ORDER = ['boilerplate', 'tests', 'wiring', 'docs'] as const;

export type RuleRole = (typeof RULE_ORDER)[number];

/**
 * Anchored, linear RegExps over the normalised path (forward slashes, no
 * leading `./`). Case-sensitive. Root-anchored folders (`dist/`, `build/`,
 * `e2e/`, `docs/`, `.github/`, `.claude/`) match only at the start of the path.
 * Inside a segment `[^/]*` is used instead of `.*`.
 */
export const ROLE_PATTERNS: Record<RuleRole, readonly RegExp[]> = {
  boilerplate: [
    /(?:^|\/)[^/]*\.lock$/,
    /(?:^|\/)(?:pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$/,
    /^(?:dist|build)\//,
    /(?:^|\/)__snapshots__\//,
    /\.snap$/,
    /(?:^|\/)[^/]*\.generated\.[^/]*$/,
    /\.min\.js$/,
  ],
  tests: [
    /\.test\.tsx?$/,
    /\.it\.test\.ts$/,
    /\.spec\.ts$/,
    /(?:^|\/)(?:test|tests|__tests__)\//,
    /^e2e\//,
  ],
  wiring: [
    /(?:^|\/)index\.(?:ts|js)$/,
    /(?:^|\/)[^/]*\.config\.[^/]*$/,
    /(?:^|\/)tsconfig[^/]*\.json$/,
    /(?:^|\/)\.eslintrc[^/]*$/,
    /(?:^|\/)\.env[^/]*$/,
    /(?:^|\/)docker-compose[^/]*\.yml$/,
    /^(?:\.github|\.claude)\//,
  ],
  docs: [
    /\.md$/,
    /^docs\//,
    /(?:^|\/)(?:README|CHANGELOG)[^/]*$/,
    /(?:^|\/)LICENSE$/,
  ],
};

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
