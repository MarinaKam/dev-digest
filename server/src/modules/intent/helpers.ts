import type {
  Intent,
  IntentContext,
  IntentSource,
  PrIntentReport,
  UnifiedDiff,
} from '@devdigest/shared';
import {
  MAX_CHANGED_FILES,
  MAX_LINKED_REFS,
  MAX_PARSE_CHARS,
  REASON_EXTERNAL_URL,
  REASON_OTHER_REPO,
  REASON_OUTSIDE_DOC_FOLDERS,
  REASON_OVER_LIMIT,
  REASON_UNSAFE_PATH,
  REPO_DOC_EXTENSIONS,
  REPO_DOC_PREFIXES,
} from './constants.js';
import type { LinkedRef } from './types.js';

// All patterns below are linear: no quantifier is nested over user text, and the
// lookbehinds stop a match from starting inside a longer token.
const URL_RE = /https?:\/\/[^\s<>()[\]"'`]+/g;
const GITHUB_ITEM_RE =
  /^https:\/\/github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/(?:issues|pull)\/(\d{1,9})(?:[/?#].*)?$/;
const ISSUE_NUMBER_RE = /(?<![\w/&#])#(\d{1,9})\b/g;
const REPO_PATH_RE = new RegExp(
  `(?<![\\w.@:#/-])(/?(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+\\.(?:${REPO_DOC_EXTENSIONS.join('|')}))(?![\\w/-])`,
  'g',
);
const TRAILING_PUNCTUATION_RE = /[.,;:!?]+$/;

/** A repo-relative path is safe to look up: no `..`, not absolute, no NUL, no backslash. */
export function isSafeRepoPath(path: string): boolean {
  if (path.length === 0 || path.includes('\0') || path.includes('\\')) return false;
  if (path.startsWith('/')) return false;
  return path.split('/').every((segment) => segment !== '..' && segment !== '' && segment !== '.');
}

/** GitHub owner and repository names are case-insensitive. */
function isSameRepo(
  a: { owner: string; name: string },
  b: { owner: string; name: string },
): boolean {
  return (
    a.owner.toLowerCase() === b.owner.toLowerCase() && a.name.toLowerCase() === b.name.toLowerCase()
  );
}

interface Found {
  index: number;
  ref: LinkedRef;
}

/**
 * Find the references in a PR description, in body order and without
 * duplicates: GitHub issue or pull links (`#N`, `closes #N`, a github.com URL),
 * repo-relative document paths, and any other http(s) URL. The first
 * `MAX_LINKED_REFS` stay fetchable; the rest carry `skipReason`. An external
 * URL and a GitHub link to another repository always carry one: they are never
 * fetched. The author of a PR may not be allowed to read what the workspace's
 * token can read (specs/006, item 5).
 */
export function parseLinkedRefs(
  body: string | null | undefined,
  repo: { owner: string; name: string },
): LinkedRef[] {
  const text = (body ?? '').slice(0, MAX_PARSE_CHARS);
  if (text.trim() === '') return [];

  const found: Found[] = [];
  let scrubbed = text;

  for (const match of text.matchAll(URL_RE)) {
    const url = match[0].replace(TRAILING_PUNCTUATION_RE, '');
    const index = match.index ?? 0;
    scrubbed =
      scrubbed.slice(0, index) + ' '.repeat(match[0].length) + scrubbed.slice(index + match[0].length);
    const gh = GITHUB_ITEM_RE.exec(url);
    if (gh) {
      const [, owner = '', name = '', num] = gh;
      found.push({
        index,
        ref: {
          kind: 'github_issue',
          ref: `${owner}/${name}#${num}`,
          number: Number(num),
          skipReason: isSameRepo(repo, { owner, name }) ? null : REASON_OTHER_REPO,
        },
      });
    } else {
      found.push({ index, ref: { kind: 'external_url', ref: url, skipReason: REASON_EXTERNAL_URL } });
    }
  }

  for (const match of scrubbed.matchAll(ISSUE_NUMBER_RE)) {
    const num = Number(match[1]);
    found.push({
      index: match.index ?? 0,
      ref: {
        kind: 'github_issue',
        ref: `${repo.owner}/${repo.name}#${num}`,
        number: num,
        skipReason: null,
      },
    });
  }

  for (const match of scrubbed.matchAll(REPO_PATH_RE)) {
    const path = (match[1] ?? '').replace(/^\.\//, '');
    if (!isSafeRepoPath(path)) {
      // Never read, but never dropped: it is recorded as unavailable context.
      found.push({
        index: match.index ?? 0,
        ref: { kind: 'repo_file', ref: path, skipReason: REASON_UNSAFE_PATH },
      });
      continue;
    }
    if (!REPO_DOC_PREFIXES.some((prefix) => path.startsWith(prefix))) {
      // A safe path outside the document folders: recorded, never read.
      found.push({
        index: match.index ?? 0,
        ref: { kind: 'repo_file', ref: path, skipReason: REASON_OUTSIDE_DOC_FOLDERS },
      });
      continue;
    }
    found.push({
      index: match.index ?? 0,
      ref: { kind: 'repo_file', ref: path, path, skipReason: null },
    });
  }

  found.sort((a, b) => a.index - b.index);

  const seen = new Set<string>();
  const refs: LinkedRef[] = [];
  for (const { ref } of found) {
    const key = `${ref.kind}:${ref.ref.toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(ref);
  }

  let fetchable = 0;
  return refs.map((ref) => {
    if (ref.skipReason !== null) return ref;
    if (fetchable >= MAX_LINKED_REFS) return { ...ref, skipReason: REASON_OVER_LIMIT };
    fetchable += 1;
    return ref;
  });
}

/**
 * The changed files as the classifier sees them: path, `+added/-deleted`, and
 * the `@@ -a,b +c,d @@` header of each hunk, built from the parsed numbers.
 * No changed line and no text after the header reaches the output.
 */
export function renderHunkHeaders(diff: Pick<UnifiedDiff, 'files'>): string {
  const shown = diff.files.slice(0, MAX_CHANGED_FILES);
  const lines: string[] = [];
  for (const file of shown) {
    lines.push(`${file.path.replace(/[\r\n]+/g, ' ')} (+${file.additions}/-${file.deletions})`);
    for (const h of file.hunks) {
      lines.push(`  @@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@`);
    }
  }
  const hidden = diff.files.length - shown.length;
  if (hidden > 0) lines.push(`... and ${hidden} more files`);
  return lines.join('\n');
}

/** `low` when the description is empty or any linked source could not be used. */
export function deriveConfidence(
  body: string | null | undefined,
  sources: Pick<IntentSource, 'status'>[],
): IntentContext['confidence'] {
  if ((body ?? '').trim() === '') return 'low';
  return sources.some((s) => s.status === 'unavailable') ? 'low' : 'high';
}

/** Tokens the classifier input saved against sending the whole diff. */
export function computeTokenSavings(
  fullDiffTokens: number,
  inputTokens: number,
): { savedTokens: number; savedPct: number } {
  const savedTokens = Math.max(0, fullDiffTokens - inputTokens);
  const savedPct = fullDiffTokens > 0 ? Math.round((savedTokens / fullDiffTokens) * 100) : 0;
  return { savedTokens, savedPct };
}

/** The stored intent and its context as the route response. */
export function toIntentReport(prId: string, intent: Intent, context: IntentContext): PrIntentReport {
  return {
    pr_id: prId,
    intent: intent.intent,
    in_scope: intent.in_scope,
    out_of_scope: intent.out_of_scope,
    confidence: context.confidence,
    sources: context.sources,
  };
}
