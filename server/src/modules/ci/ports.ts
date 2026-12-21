import type { CiFile, RepoRef } from '@devdigest/shared';

export interface RunnerBundleReader {
  list(): string[];
  read(path: string): string;
}

export interface CiRepositoryIdentity {
  id: string;
  fullName: string;
  defaultBranch: string;
}

export interface CiWorkflowRun {
  id: number;
  attempt: number;
  repositoryId: string;
  headRepositoryId: string | null;
  event: string;
  path: string;
  sha: string;
  prNumber: number | null;
  headSha: string | null;
  baseSha: string | null;
  conclusion: string | null;
  url: string;
  createdAt: string;
}

/** CI-only capabilities; existing GitHubClient callers retain their contracts. */
export interface CiGitHub {
  repository(repo: RepoRef, signal?: AbortSignal): Promise<CiRepositoryIdentity>;
  install(repo: RepoRef, input: { files: CiFile[]; agentId: string }): Promise<{ url: string; number: number }>;
  installationState(repo: RepoRef, number: number, signal?: AbortSignal): Promise<'pending' | 'active' | 'closed'>;
  workflowRuns(repo: RepoRef, signal: AbortSignal): Promise<CiWorkflowRun[]>;
  configuration(repo: RepoRef, sha: string, signal: AbortSignal): Promise<unknown>;
  artifact(repo: RepoRef, run: CiWorkflowRun, signal: AbortSignal): Promise<Uint8Array | null>;
}
