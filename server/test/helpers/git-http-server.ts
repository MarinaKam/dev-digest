import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import type { AddressInfo } from 'node:net';

/**
 * A local smart-HTTP git server for tests: `git http-backend` behind a Node
 * HTTP server on 127.0.0.1. It records the Authorization header of every
 * request and answers 403 unless the header equals `expectedAuth`, so a test
 * can prove how a client authenticates without reaching GitHub.
 */
export interface GitHttpServer {
  /** Base URL, without a trailing slash: `http://127.0.0.1:<port>`. */
  url: string;
  /** Authorization header of each request, in order (`undefined` when absent). */
  authHeaders: (string | undefined)[];
  close(): Promise<void>;
}

/** True when this git ships `http-backend` (the tests self-skip otherwise). */
export function hasGitHttpBackend(): boolean {
  try {
    execFileSync('git', ['http-backend'], {
      env: { ...process.env, REQUEST_METHOD: 'GET', GIT_PROJECT_ROOT: '/nonexistent' },
      stdio: 'pipe',
    });
    return true;
  } catch (err) {
    // http-backend exits non-zero for the bogus request but prints a CGI reply.
    const out = String((err as { stdout?: Buffer }).stdout ?? '');
    return out.includes('Status:') || out.includes('Content-Type');
  }
}

function runBackend(
  projectRoot: string,
  req: IncomingMessage,
  res: ServerResponse,
): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const child = spawn('git', ['http-backend'], {
    env: {
      ...process.env,
      GIT_PROJECT_ROOT: projectRoot,
      GIT_HTTP_EXPORT_ALL: '1',
      PATH_INFO: decodeURIComponent(url.pathname),
      QUERY_STRING: url.search.replace(/^\?/, ''),
      REQUEST_METHOD: req.method ?? 'GET',
      CONTENT_TYPE: req.headers['content-type'] ?? '',
      HTTP_CONTENT_ENCODING: String(req.headers['content-encoding'] ?? ''),
      GIT_PROTOCOL: String(req.headers['git-protocol'] ?? ''),
      REMOTE_ADDR: '127.0.0.1',
    },
  });
  const chunks: Buffer[] = [];
  child.stdout.on('data', (c: Buffer) => chunks.push(c));
  child.on('close', () => {
    const out = Buffer.concat(chunks);
    const split = out.indexOf('\r\n\r\n');
    const head = split >= 0 ? out.subarray(0, split).toString() : '';
    const body = split >= 0 ? out.subarray(split + 4) : out;
    let status = 200;
    const headers: Record<string, string> = {};
    for (const line of head.split('\r\n')) {
      const i = line.indexOf(':');
      if (i < 0) continue;
      const name = line.slice(0, i).trim();
      const value = line.slice(i + 1).trim();
      if (name.toLowerCase() === 'status') status = Number.parseInt(value, 10);
      else headers[name] = value;
    }
    res.writeHead(status, headers);
    res.end(body);
  });
  req.pipe(child.stdin);
}

export async function startGitHttpServer(
  projectRoot: string,
  expectedAuth: string,
): Promise<GitHttpServer> {
  const authHeaders: (string | undefined)[] = [];
  const server = createServer((req, res) => {
    authHeaders.push(req.headers.authorization);
    if (req.headers.authorization !== expectedAuth) {
      // 403, not 401: a 401 makes git ask the credential helpers.
      res.writeHead(403, { 'Content-Type': 'text/plain' });
      res.end('forbidden');
      return;
    }
    runBackend(projectRoot, req, res);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    authHeaders,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}
