/**
 * Credential scrubbing for text that leaves the process boundary: log lines,
 * the `jobs.error` column, API responses. Defence in depth: the git adapter
 * never puts a token into a URL, and these helpers catch what slips through
 * anyway (an old clone's remote URL, a future caller).
 */

const REDACTED = '[REDACTED]';

const PATTERNS: readonly [RegExp, string][] = [
  // userinfo of any URL: https://user:secret@host -> https://[REDACTED]@host
  [/\b([a-z][a-z0-9+.-]*:\/\/)[^\s/@'"]+@/gi, `$1${REDACTED}@`],
  // the username git uses for a token, with whatever follows it
  [/x-access-token:[^\s@'"]*/gi, `x-access-token:${REDACTED}`],
  // an HTTP Authorization header value (Basic, Bearer, token)
  [/(authorization:\s*)(basic|bearer|token)\s+[^\s'"]+/gi, `$1$2 ${REDACTED}`],
  // GitHub token formats: fine-grained and classic PATs, OAuth/app tokens
  [/\bgithub_pat_[A-Za-z0-9_]+/g, REDACTED],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, REDACTED],
];

/** Replace every credential-looking substring of `text` with `[REDACTED]`. */
export function redactSecrets(text: string): string {
  return PATTERNS.reduce((out, [pattern, replacement]) => out.replace(pattern, replacement), text);
}

/**
 * Drop the username and password from a URL. A string that is not a URL
 * (`git@github.com:owner/repo.git`) is returned unchanged.
 */
export function stripUrlCredentials(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return url;
  }
  if (!parsed.username && !parsed.password) return url;
  parsed.username = '';
  parsed.password = '';
  return parsed.toString();
}
