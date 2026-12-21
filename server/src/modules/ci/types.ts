import type { CiFailOn } from '@devdigest/shared';

export interface InstallationRecord {
  id: string;
  agentId: string;
  workspaceId: string | null;
  repositoryId: string | null;
  repo: string;
  targetType: 'gha' | 'circle' | 'jenkins' | 'cli';
  status: string;
  workflowVersion: string | null;
  prUrl: string | null;
  prNumber: number | null;
  ciFailOn: string;
  installedAt: Date;
}

export interface CiProvenance {
  workspaceId: string;
  installationId: string;
  repositoryId: string;
  repo: string;
  actionsRunId: string;
  attempt: number;
  reviewedSha: string;
  prNumber: number;
  actionsJobUrl: string;
  agentName: string;
  workflowVersion: string;
  ciFailOn: CiFailOn;
  fingerprint: string;
}
