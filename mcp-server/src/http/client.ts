import type {
  Agent,
  BlastRadius,
  ConventionList,
  PrMeta,
  Repo,
  ReviewRecord,
  ReviewRunResponse,
  RunSummary,
} from '@devdigest/shared';
import { config } from '../config.js';
import type { DevDigestApi } from '../core/ports.js';

/** fetch rejected or timed out: the API is not reachable at `url`. */
export class ApiUnreachableError extends Error {
  constructor(readonly url: string) {
    super(`DevDigest API unreachable at ${url}`);
    this.name = 'ApiUnreachableError';
  }
}

/** The API answered with a non-2xx status. `code`/`message` come from its error envelope. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly url: string,
    readonly code: string,
    message: string,
  ) {
    super(`DevDigest API error ${status} ${code}: ${message}`);
    this.name = 'ApiError';
  }
}

function readEnvelope(body: unknown): { code: string; message: string } | undefined {
  if (typeof body !== 'object' || body === null) return undefined;
  const error = (body as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return undefined;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== 'string' || typeof message !== 'string') return undefined;
  return { code, message };
}

/** The only place that talks HTTP. Read-only calls plus exactly one write (start a review). */
export class HttpDevDigestApi implements DevDigestApi {
  constructor(private readonly baseUrl: string = config.apiUrl) {}

  private async send<T>(path: string, init: RequestInit): Promise<T> {
    const url = `${this.baseUrl}${path}`;
    let res: Response;
    try {
      res = await fetch(url, { ...init, signal: AbortSignal.timeout(config.requestTimeoutMs) });
    } catch {
      throw new ApiUnreachableError(this.baseUrl);
    }

    let body: unknown;
    try {
      body = await res.json();
    } catch {
      body = undefined;
    }

    if (!res.ok) {
      const envelope = readEnvelope(body);
      throw new ApiError(
        res.status,
        url,
        envelope?.code ?? 'unknown',
        envelope?.message ?? res.statusText,
      );
    }
    return body as T;
  }

  private get<T>(path: string): Promise<T> {
    return this.send<T>(path, { method: 'GET', headers: { accept: 'application/json' } });
  }

  listAgents(): Promise<Agent[]> {
    return this.get<Agent[]>('/agents');
  }

  listRepos(): Promise<Repo[]> {
    return this.get<Repo[]>('/repos');
  }

  listPulls(repoId: string): Promise<PrMeta[]> {
    return this.get<PrMeta[]>(`/repos/${encodeURIComponent(repoId)}/pulls`);
  }

  /** The only write call. Never retried: it is not idempotent and the route allows 10 per minute. */
  triggerReview(pullId: string, agentId: string): Promise<ReviewRunResponse> {
    return this.send<ReviewRunResponse>(`/pulls/${encodeURIComponent(pullId)}/review`, {
      method: 'POST',
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ agentId }),
    });
  }

  listRuns(pullId: string): Promise<RunSummary[]> {
    return this.get<RunSummary[]>(`/pulls/${encodeURIComponent(pullId)}/runs`);
  }

  listReviews(pullId: string): Promise<ReviewRecord[]> {
    return this.get<ReviewRecord[]>(`/pulls/${encodeURIComponent(pullId)}/reviews`);
  }

  listConventions(repoId: string): Promise<ConventionList> {
    return this.get<ConventionList>(`/repos/${encodeURIComponent(repoId)}/conventions`);
  }

  getBlastRadius(pullId: string): Promise<BlastRadius> {
    return this.get<BlastRadius>(`/pulls/${encodeURIComponent(pullId)}/blast`);
  }
}
