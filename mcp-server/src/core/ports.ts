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

/** What the core needs from DevDigest. Implemented by the HTTP adapter. */
export interface DevDigestApi {
  listAgents(): Promise<Agent[]>;
  listRepos(): Promise<Repo[]>;
  listPulls(repoId: string): Promise<PrMeta[]>;
  triggerReview(pullId: string, agentId: string): Promise<ReviewRunResponse>;
  listRuns(pullId: string): Promise<RunSummary[]>;
  listReviews(pullId: string): Promise<ReviewRecord[]>;
  listConventions(repoId: string): Promise<ConventionList>;
  getBlastRadius(pullId: string): Promise<BlastRadius>;
}
