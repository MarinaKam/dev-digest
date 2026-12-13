/**
 * Directories never walked by the indexer and never listed as project context.
 * Shared so the two features agree on one list without importing each other.
 */
export const EXCLUDED_DIRS = [
  'node_modules',
  'dist',
  'build',
  'coverage',
  '.next',
  'out',
  'vendor',
  '.git',
] as const;
