import { and, desc, eq } from 'drizzle-orm';
import type { CiRun } from '@devdigest/shared';
import { CiFailOn } from '@devdigest/shared';
import type { DbExecutor } from '../../db/client.js';
import * as t from '../../db/schema.js';
import { ConflictError, NotFoundError } from '../../platform/errors.js';
import type { CiProvenance, InstallationRecord } from './types.js';

export class CiRepository {
  constructor(private readonly db: DbExecutor) {}

  async list(workspaceId: string, agentId?: string): Promise<InstallationRecord[]> {
    return this.db.select().from(t.ciInstallations).where(and(eq(t.ciInstallations.workspaceId, workspaceId), agentId ? eq(t.ciInstallations.agentId, agentId) : undefined));
  }

  async save(input: Omit<InstallationRecord, 'id' | 'installedAt'>): Promise<InstallationRecord> {
    const { workspaceId, repositoryId } = input;
    if (!workspaceId || !repositoryId) throw new NotFoundError('Installation identity missing');
    return this.db.transaction(async (tx) => {
      const [agent] = await tx.select({ id: t.agents.id }).from(t.agents).where(and(eq(t.agents.id, input.agentId), eq(t.agents.workspaceId, workspaceId)));
      if (!agent) throw new NotFoundError('Agent not found');
      const [existing] = await tx.select().from(t.ciInstallations).where(and(eq(t.ciInstallations.workspaceId, workspaceId), eq(t.ciInstallations.repositoryId, repositoryId)));
      if (existing && existing.agentId !== input.agentId) throw new ConflictError('Another agent is installed in this repository.');
      const [row] = await tx.insert(t.ciInstallations).values(input).onConflictDoUpdate({
        target: [t.ciInstallations.workspaceId, t.ciInstallations.repositoryId], set: input,
        setWhere: eq(t.ciInstallations.agentId, input.agentId),
      }).returning();
      if (!row) throw new ConflictError('Another agent is installed in this repository.');
      return row;
    });
  }

  async setStatus(workspaceId: string, id: string, status: string): Promise<void> {
    await this.db.update(t.ciInstallations).set({ status }).where(and(eq(t.ciInstallations.id, id), eq(t.ciInstallations.workspaceId, workspaceId)));
  }

  /** Called within the container unit of work, before creating the canonical run. */
  async reserve(input: CiProvenance): Promise<string | null> {
    const [row] = await this.db.insert(t.ciRunMetadata).values(input).onConflictDoNothing().returning({ id: t.ciRunMetadata.id });
    if (row) return row.id;
    const [existing] = await this.db.select().from(t.ciRunMetadata).where(and(
      eq(t.ciRunMetadata.workspaceId, input.workspaceId), eq(t.ciRunMetadata.repositoryId, input.repositoryId),
      eq(t.ciRunMetadata.actionsRunId, input.actionsRunId), eq(t.ciRunMetadata.attempt, input.attempt),
    ));
    if (!existing || existing.fingerprint !== input.fingerprint) throw new ConflictError('Conflicting result for an imported CI execution.');
    return null;
  }

  async attach(workspaceId: string, id: string, runId: string): Promise<void> {
    await this.db.update(t.ciRunMetadata).set({ runId }).where(and(eq(t.ciRunMetadata.id, id), eq(t.ciRunMetadata.workspaceId, workspaceId)));
  }

  async runs(workspaceId: string): Promise<CiRun[]> {
    const rows = await this.db.select({ run: t.agentRuns, meta: t.ciRunMetadata }).from(t.ciRunMetadata)
      .innerJoin(t.agentRuns, eq(t.agentRuns.id, t.ciRunMetadata.runId))
      .where(and(eq(t.ciRunMetadata.workspaceId, workspaceId), eq(t.agentRuns.workspaceId, workspaceId), eq(t.agentRuns.source, 'ci')))
      .orderBy(desc(t.agentRuns.ranAt)).limit(200);
    return rows.map(({ run, meta }) => ({
      id: run.id, ci_installation_id: meta.installationId, pr_number: meta.prNumber,
      ran_at: run.ranAt.toISOString(), status: run.status, findings_count: run.findingsCount,
      cost_usd: run.costUsd, github_url: meta.actionsJobUrl, source: run.source,
      agent: meta.agentName, agent_id: run.agentId, repo: meta.repo,
      duration_s: run.durationMs === null ? null : run.durationMs / 1000,
      verdict: run.findingsCount === 0 ? 'approve' : (run.blockers ?? 0) > 0 ? 'request_changes' : 'comment',
      reviewed_sha: meta.reviewedSha, actions_job_url: meta.actionsJobUrl,
      workflow_version: meta.workflowVersion, ci_fail_on: CiFailOn.parse(meta.ciFailOn),
    }));
  }
}
