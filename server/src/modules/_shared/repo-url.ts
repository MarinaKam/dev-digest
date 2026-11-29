/**
 * Pure URL rule: a repo URL is stored and shown without its userinfo.
 *
 * It lives in `_shared` (domain ring) so a service can use it without importing
 * `src/platform/`. `src/platform/redact.ts` re-exports it for the git adapter,
 * which may not import a module file.
 */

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
