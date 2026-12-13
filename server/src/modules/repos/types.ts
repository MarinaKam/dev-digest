import type { RepoAccessCode } from '@devdigest/shared';

/** A repository registered in a workspace. Not inferred from a table. */
export interface RepoRecord {
  id: string;
  workspaceId: string;
  owner: string;
  name: string;
  fullName: string;
  defaultBranch: string;
  clonePath: string | null;
  lastPolledAt: Date | null;
  createdBy: string | null;
  /** Code of the latest PR-list sync when it failed; null when it worked (spec 005). */
  syncProblem: RepoAccessCode | null;
  syncProblemAt: Date | null;
}

/** The latest clone job of a repo, as far as its access state needs it. */
export interface CloneAttempt {
  status: 'queued' | 'running' | 'done' | 'failed';
  /** The job's stored error: already redacted, and never sent to the client. */
  error: string | null;
  /** When it finished, or when it was scheduled while it has not. */
  at: Date;
  /** `access_restored` when the job is the automatic retry of spec 005, rule 12. */
  trigger: string | null;
}
