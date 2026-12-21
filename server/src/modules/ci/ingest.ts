import type { CiRefreshResult } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { readResultArchive } from './archive.js';
import { blockerCount, ExportMarker, fingerprint, IngestResult, parseRepo, validRun } from './helpers.js';
import type { CiGitHub, CiWorkflowRun } from './ports.js';
import type { InstallationRecord } from './types.js';


async function importRun(container: Container, github: CiGitHub, installation: InstallationRecord, run: CiWorkflowRun, signal: AbortSignal): Promise<boolean> {
  const { workspaceId, repositoryId } = installation;
  const { baseSha, prNumber } = run;
  if (!workspaceId || !repositoryId || !baseSha || !prNumber) throw new Error('Missing identity');
  const repo = parseRepo(installation.repo);
  if (!validRun(run, repositoryId)) throw new Error('Run identity mismatch');
  const config = ExportMarker.parse(await github.configuration(repo, baseSha, signal));
  if (config.agent_id !== installation.agentId) throw new Error('Foreign agent configuration');
  const bytes = await github.artifact(repo, run, signal);
  if (!bytes) throw new Error('Missing artifact');
  const payload = readResultArchive(bytes);
  const entries = Array.isArray(payload) ? payload : [payload];
  if (entries.length !== 1) throw new Error('Ambiguous agent result');
  const result = IngestResult.parse(entries[0]);
  if (result.agent !== config.agent_name || result.pr_number !== run.prNumber) throw new Error('Result identity mismatch');
  const provenance = {
    workspaceId: workspaceId, installationId: installation.id,
    repositoryId: repositoryId, repo: installation.repo,
    actionsRunId: String(run.id), attempt: run.attempt, reviewedSha: run.sha,
    prNumber: prNumber, actionsJobUrl: run.url, agentName: config.agent_name,
    workflowVersion: config.workflow_version, ciFailOn: config.ci_fail_on,
    fingerprint: fingerprint({ result, agent: config.agent_id, config, sha: run.sha, repository: run.repositoryId }),
  };
  return container.unitOfWork(async (work) => {
    const id = await work.ci.reserve(provenance);
    if (!id) return false;
    const runId = await work.reviews.createCiAgentRun({
      workspaceId: workspaceId, agentId: installation.agentId,
      ranAt: new Date(run.createdAt), durationMs: result.duration_ms ?? null,
      costUsd: result.cost_usd, findingsCount: result.findings_count,
      blockers: blockerCount(result, config.ci_fail_on),
    });
    await work.ci.attach(workspaceId, id, runId);
    return true;
  });
}

/** One selected installation; no public push/result endpoint and no automatic polling. */
export async function refreshCiRuns(container: Container, workspaceId: string, installationId: string): Promise<CiRefreshResult> {
  const installation = (await container.ciRepo.list(workspaceId)).find((item) => item.id === installationId);
  if (!installation) throw new NotFoundError('Installation not found');
  const result: CiRefreshResult = { degraded: false, imported: 0, skipped: 0, incomplete: false, message: null };
  const signal = AbortSignal.timeout(60_000);
  try {
    const github = await container.ciGithub();
    const repo = parseRepo(installation.repo);
    const identity = await github.repository(repo, signal);
    if (identity.id !== installation.repositoryId) throw new Error('Repository identity changed');
    if (installation.prNumber) {
      const status = await github.installationState(repo, installation.prNumber, signal);
      await container.ciRepo.setStatus(workspaceId, installation.id, status);
    }
    const runs = await github.workflowRuns(repo, signal);
    result.incomplete = runs.length === 100;
    for (const run of runs) {
      if (signal.aborted) { result.incomplete = true; break; }
      if (!run.conclusion) continue;
      try {
        if (await importRun(container, github, installation, run, signal)) result.imported++;
      } catch { result.skipped++; }
    }
  } catch {
    result.degraded = true;
    result.message = 'GitHub CI refresh is unavailable. Existing history is preserved; check access and retry.';
  }
  if (result.skipped > 0) {
    result.degraded = true;
    result.message = 'Some results were missing, expired or could not be verified. Existing history is preserved.';
  }
  return result;
}
