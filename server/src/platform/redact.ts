/**
 * Credential scrubbing for text that leaves the process boundary. The rules
 * are pure domain code in `src/modules/_shared/`; they are re-exported here for
 * platform code and adapters, which may import platform but not a module file.
 * Services and other module files import them from `../_shared/` directly, so
 * no module depends on platform for them.
 */
export { redactSecrets } from '../modules/_shared/redact.js';
export { stripUrlCredentials } from '../modules/_shared/repo-url.js';
