/**
 * Project-context path rules. Pure: strings in, strings out, no I/O.
 *
 * These are TEXT rules only. A path that passes them is still not safe to read
 * or write: symlinks and real-path containment are checked by the clone reader.
 */

export const MAX_ATTACHED_PATHS = 30;
export const MAX_CONTEXT_PATH_CHARS = 512;
export const DEFAULT_CONTEXT_GLOBS: readonly string[] = ['**/{specs,docs,insights}/**/*.md'];

export type ContextDocKind = 'specs' | 'docs' | 'insights';
export type ContextPathMatcher = (path: string) => boolean;

export type ContextPathProblemReason = 'unsafe' | 'no_glob_match' | 'duplicate' | 'too_many';
export interface ContextPathProblem {
  /** The offending path; null for a list-level problem (`too_many`). */
  path: string | null;
  reason: ContextPathProblemReason;
}

/** `"`, `<`, `>`, `\`, control characters, line and paragraph separators (NUL included). */
const FORBIDDEN_CHARS = /["<>\\\p{Cc}\p{Zl}\p{Zp}]/u;
/** Characters a glob may contain besides the wildcards `* ? { } ,`. */
const GLOB_LITERAL = /^[A-Za-z0-9_.\-/ ]$/;

function escapeRegex(ch: string): string {
  return ch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Translate a glob fragment with no braces to a regex source. */
function fragmentToRegex(fragment: string): string {
  let out = '';
  for (let i = 0; i < fragment.length; i++) {
    const ch = fragment[i] as string;
    if (ch === '*') {
      if (fragment[i + 1] === '*') {
        i++;
        if (fragment[i + 1] === '/') {
          i++;
          out += '(?:.*/)?';
        } else {
          out += '.*';
        }
      } else {
        out += '[^/]*';
      }
    } else if (ch === '?') {
      out += '[^/]';
    } else {
      out += escapeRegex(ch);
    }
  }
  return out;
}

function compileOne(glob: string): RegExp {
  if (glob.length === 0) throw new Error('empty glob');
  if (!glob.endsWith('.md')) throw new Error(`glob "${glob}" must end in .md`);
  let source = '';
  let inBrace = false;
  let fragment = '';
  const flush = () => {
    source += fragmentToRegex(fragment);
    fragment = '';
  };
  for (const ch of glob) {
    if (ch === '{') {
      if (inBrace) throw new Error(`glob "${glob}": nested braces are not supported`);
      flush();
      inBrace = true;
      source += '(?:';
    } else if (ch === '}') {
      if (!inBrace) throw new Error(`glob "${glob}": unbalanced "}"`);
      flush();
      inBrace = false;
      source += ')';
    } else if (ch === ',') {
      if (!inBrace) throw new Error(`glob "${glob}": "," is only allowed inside {a,b}`);
      flush();
      source += '|';
    } else if (ch === '*' || ch === '?' || GLOB_LITERAL.test(ch)) {
      fragment += ch;
    } else {
      throw new Error(`glob "${glob}": unsupported syntax "${ch}" (only **, *, ? and {a,b})`);
    }
  }
  if (inBrace) throw new Error(`glob "${glob}": unclosed "{"`);
  flush();
  return new RegExp(`^${source}$`);
}

/**
 * Compile the configured globs to one matcher. Supports `**`, `*`, `?` and
 * `{a,b}`; throws, naming the glob, on any other syntax or a glob that does not
 * end in `.md`. `*` and `?` never cross a `/`.
 */
export function compileContextGlobs(globs: readonly string[]): ContextPathMatcher {
  const patterns = globs.map(compileOne);
  return (path) => patterns.some((re) => re.test(path));
}

/** A posix, relative, `.md` path without `..`, backslash, quote, angle bracket or control character. */
export function isSafeContextPath(path: string): boolean {
  if (typeof path !== 'string') return false;
  if (path.length === 0 || path.length > MAX_CONTEXT_PATH_CHARS) return false;
  if (!path.endsWith('.md')) return false;
  if (FORBIDDEN_CHARS.test(path)) return false;
  if (path.startsWith('/') || /^[A-Za-z]:/.test(path)) return false;
  return path.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..');
}

const KINDS: readonly string[] = ['specs', 'docs', 'insights'];

/** The nearest folder named specs, docs or insights counting up from the file; `docs` otherwise. */
export function contextDocKind(path: string): ContextDocKind {
  const folders = path.split('/').slice(0, -1);
  for (let i = folders.length - 1; i >= 0; i--) {
    const name = folders[i] as string;
    if (KINDS.includes(name)) return name as ContextDocKind;
  }
  return 'docs';
}

/** Every problem of an attachment list (AC-15, NFR-3); empty means the list is valid. */
export function validateAttachmentPaths(
  paths: readonly string[],
  matcher: ContextPathMatcher,
): ContextPathProblem[] {
  const problems: ContextPathProblem[] = [];
  if (paths.length > MAX_ATTACHED_PATHS) problems.push({ path: null, reason: 'too_many' });
  const seen = new Set<string>();
  for (const path of paths) {
    if (!isSafeContextPath(path)) problems.push({ path, reason: 'unsafe' });
    else if (!matcher(path)) problems.push({ path, reason: 'no_glob_match' });
    if (seen.has(path)) problems.push({ path, reason: 'duplicate' });
    seen.add(path);
  }
  return problems;
}

/** Agent paths first, then each skill's list in order; a repeat keeps its first position only (AC-16). */
export function mergeContextPaths(
  agentPaths: readonly string[],
  skillPathLists: readonly (readonly string[])[],
): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const path of [...agentPaths, ...skillPathLists.flat()]) {
    if (seen.has(path)) continue;
    seen.add(path);
    merged.push(path);
  }
  return merged;
}
