/**
 * Credential scrubbing for text that leaves the process boundary: log lines,
 * the `jobs.error` column, run errors and traces, API responses. Defence in
 * depth: the git adapter never puts a token into a URL, and this catches what
 * slips through anyway (an old clone's remote URL, a provider error that quotes
 * a key, a future caller).
 *
 * Pure domain code with no imports, so services and pure files may use it;
 * `src/platform/redact.ts` re-exports it for platform and adapters.
 */

const REDACTED = '[REDACTED]';

const PATTERNS: readonly [RegExp, string][] = [
  // userinfo of any URL: https://user:secret@host -> https://[REDACTED]@host.
  // The scheme is capped at 32 characters: unbounded, a long run such as
  // "a.a.a.…" made this pattern quadratic (3 s for 120 KB), and every Live Log
  // line now passes through here.
  [/\b([a-z][a-z0-9+.-]{0,31}:\/\/)[^\s/@'"]+@/gi, `$1${REDACTED}@`],
  // the username git uses for a token, with whatever follows it
  [/x-access-token:[^\s@'"]*/gi, `x-access-token:${REDACTED}`],
  // an HTTP Authorization header value (Basic, Bearer, token)
  [/(authorization:\s*)(basic|bearer|token)\s+[^\s'"]+/gi, `$1$2 ${REDACTED}`],
  // GitHub token formats: fine-grained and classic PATs, OAuth/app tokens
  [/\bgithub_pat_[A-Za-z0-9_]+/g, REDACTED],
  [/\bgh[pousr]_[A-Za-z0-9]{20,}/g, REDACTED],
];

/**
 * Model-provider keys: sk-..., sk-proj-..., sk-ant-..., sk-or-v1-.... The match
 * takes the whole run of key characters at once, so the scan stays linear even
 * on adversarial input such as "sk-sk-sk-..." (the earlier lookahead form was
 * quadratic: 60 KB took over a second). Whether it is a key is decided after
 * the match: 20+ characters including a digit, so a hyphenated word such as
 * "sk-learn-pipeline-config" is left alone.
 */
const PROVIDER_KEY = /\bsk-[A-Za-z0-9_-]{20,}/g;

/** Replace every credential-looking substring of `text` with `[REDACTED]`. */
export function redactSecrets(text: string): string {
  const scrubbed = PATTERNS.reduce(
    (out, [pattern, replacement]) => out.replace(pattern, replacement),
    text,
  );
  return scrubbed.replace(PROVIDER_KEY, (match) => (/\d/.test(match) ? REDACTED : match));
}
