/**
 * repo-intel constants. Phase-tagged: [T1] used now; [T2]/[T3]
 * exported early so the pipeline lands against a single source of truth.
 */

// --- Job kinds (registered on JobRunner) -----------------------------------
// The two kinds the repos module enqueues are declared in _shared/job-kinds.ts.
export { INDEX_JOB_KIND, REFRESH_JOB_KIND } from '../_shared/job-kinds.js';
/** Manual "re-analyze": fetch latest from origin + incremental reindex. */
export const RESYNC_JOB_KIND = 'repo-intel-resync';

// --- Walk / parse scope -----------------------------------------------------
/** [T1] Files we parse (diff-scoped in T1; whole walk in T2). */
export const SUPPORTED_EXT = ['.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs'] as const;

/** [T1] Directories never walked. `.gitignore` is layered on top in T2 walk. */
export { EXCLUDED_DIRS } from '../_shared/excluded-dirs.js';

// --- Read-time limits -------------------------------------------------------
/** [T1] Caller fan-out cap per changed symbol (ORDER BY rank DESC LIMIT N). */
export const MAX_CALLERS_PER_SYMBOL = 20;

/**
 * [T1] Bumped whenever the AST extractor or symbol schema changes. A mismatch
 * with `repo_index_state.indexer_version` forces a full reindex.
 *
 * v2 (T3): graph + decl_file resolution + file_rank + repo-map landed, so every
 * T2 `partial` index must be rebuilt to gain the rank-driven data.
 */
export const INDEXER_VERSION = 2;

// --- [T2] Full-index limits (documented now, enforced in the pipeline) ------
export const MAX_INDEXED_FILES = 5000;
export const MAX_FILE_SIZE = 400 * 1024; // 400 KB
export const MAX_PARSE_MS_PER_FILE = 2000;
/** Soft self-watch budget (< JobRunner hard 120s) → finish as `partial`. */
export const INDEX_SOFT_BUDGET_MS = 110_000;

// --- [T3] Graph / hotness / repo-map ---------------------------------------
export const BFS_DEPTH = 2;
export const HOTNESS_WINDOW_DAYS = 180;
export const DEFAULT_REPO_MAP_TOKEN_BUDGET = 1500;

// --- Onboarding reads (`getRankedFiles`, `getRepoFacts`) ---------------------
/**
 * Root manifests `getRepoFacts` reads, in this order, stopping after
 * `REPO_FACTS_MAX_MANIFESTS` files that exist. Root only: no globbing.
 */
export const REPO_FACTS_MANIFESTS = [
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'go.mod',
  'Cargo.toml',
  'pom.xml',
  'Dockerfile',
  'docker-compose.yml',
  'compose.yaml',
  'Makefile',
] as const;
export const REPO_FACTS_MAX_MANIFESTS = 8;
/** A manifest is read at most this far; a bigger one is cut. */
export const REPO_FACTS_MANIFEST_MAX_BYTES = 64 * 1024;
export const REPO_FACTS_MAX_DEPENDENCIES = 30;
export const REPO_FACTS_MAX_FOLDERS = 30;
export const REPO_FACTS_MAX_ROUTES = 40;
export const REPO_FACTS_MAX_COMMANDS = 20;
export const REPO_FACTS_MAX_STRING = 200;
/** Folder depth of `foldersWithCounts` (`src/modules`). */
export const REPO_FACTS_FOLDER_DEPTH = 2;
/** `getRankedFiles` reads this many times `n` rows before the junk filter. */
export const RANKED_FILES_OVERFETCH = 10;
