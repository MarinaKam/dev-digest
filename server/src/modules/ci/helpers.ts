import { createHash } from 'node:crypto';
import { z } from 'zod';
import { CiFailOn, CiResultArtifact, type CiFile, type CiInstallation, type RepoRef } from '@devdigest/shared';
import { BadRequestError } from '../../platform/errors.js';
import type { InstallationRecord } from './types.js';
import type { CiWorkflowRun } from './ports.js';

export function parseRepo(repo: string): RepoRef {
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) throw new BadRequestError('Use owner/repository.');
  const [owner, name] = repo.split('/');
  if (!owner || !name) throw new BadRequestError('Invalid repository.');
  if (owner === '.' || owner === '..' || name === '.' || name === '..') throw new BadRequestError('Invalid repository.');
  return { owner, name };
}

export function fingerprint(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function bundleRevision(files: CiFile[], repo: string): string {
  return fingerprint({ repo: repo.toLowerCase(), files });
}

export function installationDto(row: InstallationRecord): CiInstallation {
  return { id: row.id, agent_id: row.agentId, repo: row.repo, target_type: row.targetType,
    installed_at: row.installedAt.toISOString(), status: row.status, workflow_version: row.workflowVersion,
    pr_url: row.prUrl, ci_fail_on: CiFailOn.parse(row.ciFailOn) };
}

const Count = z.number().int().min(0).max(10_000);
export const IngestResult = CiResultArtifact.extend({
  findings_count: Count, critical: Count, warning: Count, suggestion: Count,
  cost_usd: z.number().finite().nonnegative().nullable(),
  duration_ms: z.number().int().min(0).max(2_147_483_647).nullish(),
  pr_number: z.number().int().positive(),
}).refine((value) => value.findings_count === value.critical + value.warning + value.suggestion, 'Severity counts must sum to findings_count');
export type IngestResult = z.infer<typeof IngestResult>;

export const ExportMarker = z.object({
  agent_id: z.string().uuid(), agent_name: z.string().min(1), ci_fail_on: CiFailOn,
  workflow_version: z.string().min(1), paths: z.array(z.string()),
});

/** Authenticated run metadata is the lab provenance source, not caller JSON. */
export function validRun(run: CiWorkflowRun, repositoryId: string): boolean {
  return run.repositoryId === repositoryId && run.headRepositoryId === repositoryId &&
    run.event === 'pull_request' && run.path === '.github/workflows/devdigest-review.yml' &&
    run.prNumber !== null && run.prNumber > 0 && /^[a-f0-9]{40}$/.test(run.sha) &&
    run.headSha === run.sha && run.baseSha !== null && /^[a-f0-9]{40}$/.test(run.baseSha) &&
    Number.isSafeInteger(run.id) && run.id > 0 && Number.isSafeInteger(run.attempt) && run.attempt > 0;
}

export function blockerCount(result: IngestResult, policy: CiFailOn): number {
  if (policy === 'never') return 0;
  if (policy === 'critical') return result.critical;
  if (policy === 'warning') return result.critical + result.warning;
  return result.findings_count;
}
