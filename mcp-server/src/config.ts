const DEFAULT_API_URL = 'http://localhost:3001';

/**
 * Reads DEVDIGEST_API_URL: trimmed, http(s) only, no trailing slash.
 * It is the only network target of this server and no secret is read here.
 */
function readApiUrl(raw: string | undefined): string {
  const value = (raw ?? '').trim() || DEFAULT_API_URL;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('DEVDIGEST_API_URL must be a valid http(s) URL, e.g. http://localhost:3001');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('DEVDIGEST_API_URL must use http: or https:');
  }
  return value.replace(/\/+$/, '');
}

export const config = {
  apiUrl: readApiUrl(process.env.DEVDIGEST_API_URL),
  pollIntervalMs: 2000,
  runTimeoutMs: 120000,
  requestTimeoutMs: 30000,
} as const;
