/**
 * Intent module values. Pure: no imports from a repository, service or routes.
 */
import type { ReasoningEffort } from '@devdigest/shared';

/** Linked references kept per PR; the rest are recorded as unavailable. */
export const MAX_LINKED_REFS = 5;

/** Total bytes of linked-source text sent to the classifier. */
export const MAX_SOURCES_BYTES = 12_000;

/** Bytes of one linked source sent to the classifier. */
export const MAX_SOURCE_BYTES = 4_000;

/** Characters of the PR description sent to the classifier. */
export const MAX_BODY_CHARS = 4_000;

/** Characters of the PR description scanned for references (bounds the regex work). */
export const MAX_PARSE_CHARS = 64_000;

/** Changed files listed to the classifier; the rest are counted in one line. */
export const MAX_CHANGED_FILES = 200;

/** File extensions a repo-relative reference may point at. */
export const REPO_DOC_EXTENSIONS = ['md', 'mdx', 'txt', 'yaml', 'yml', 'json'] as const;

/**
 * Folders a repo-relative reference may be read from. `e2e/specs/` holds test
 * flows, not design documents, so it is left out.
 */
export const REPO_DOC_PREFIXES = [
  'docs/',
  'specs/',
  'plans/',
  'server/specs/',
  'client/specs/',
  'reviewer-core/specs/',
] as const;

export const CLASSIFIER_TEMPERATURE = 0.1;
/** Classifying a PR needs no hidden reasoning (OpenRouter; other providers ignore it). */
export const CLASSIFIER_REASONING: { effort: ReasoningEffort } = { effort: 'none' };

export const REASON_OVER_LIMIT = 'over the limit';
export const REASON_EXTERNAL_URL = 'external URLs are not fetched';
export const REASON_OTHER_REPO = 'issues of another repository are not read';
export const REASON_UNSAFE_PATH = 'path outside the repository is not read';
export const REASON_OUTSIDE_DOC_FOLDERS = 'only files under docs/, specs/ or plans/ are read';
