import type { MultiAgentRun, MultiAgentRunTriggerResult } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { AppError, NotFoundError } from '../../platform/errors.js';
import { ReviewRunExecutor, type Logger } from './run-executor.js';
import { computeConflicts, multiRunTotals } from './multi-agent-conflicts.js';

export class MultiAgentReviewService {
  constructor(private container: Container) {}

  async trigger(workspaceId: string, prId: string, agentIds: string[], logger?: Logger): Promise<MultiAgentRunTriggerResult> {
    const repo = this.container.reviewRepo;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const repository = await repo.getRepo(pull.repoId);
    if (!repository) throw new NotFoundError('Repo not found');
    const requestedIds = agentIds.map((id) => id.toLowerCase());
    if (!requestedIds.length || new Set(requestedIds).size !== requestedIds.length) {
      throw new AppError('invalid_run_request', 'Select distinct agents', 400);
    }
    const selected = await Promise.all(requestedIds.map((id) => this.container.agentsRepo.getById(workspaceId, id)));
    if (selected.some((agent) => !agent)) throw new NotFoundError('Agent not found');
    const agents = selected.filter((agent) => agent !== undefined);
    if (agents.some((agent) => !agent.enabled)) throw new AppError('invalid_run_request', 'Selected agent is disabled', 400);
    const parent = await repo.createMultiRun(workspaceId, prId, agents);
    const jobs = agents.map((agent, index) => {
      const runId = parent.runIds[index];
      if (!runId) throw new Error('Missing persisted child identity');
      return { agent, runId };
    });
    const executor = new ReviewRunExecutor(this.container, repo, this.container.agentsRepo);
    void executor.executeRuns(workspaceId, pull, repository, jobs, logger).catch(() => {
      logger?.error({ multiRunId: parent.id }, 'Multi-agent background execution failed');
    });
    return { id: parent.id, pr_id: prId, targets: jobs.map(({ agent, runId }) => ({ run_id: runId, agent_id: agent.id, agent_name: agent.name })) };
  }

  async latest(workspaceId: string, prId?: string) {
    if (prId && !await this.container.reviewRepo.getPull(workspaceId, prId)) throw new NotFoundError('Pull request not found');
    return this.container.reviewRepo.latestMultiRun(workspaceId, prId);
  }

  async read(workspaceId: string, prId: string, multiRunId?: string): Promise<MultiAgentRun> {
    const repo = this.container.reviewRepo;
    const pull = await repo.getPull(workspaceId, prId);
    if (!pull) throw new NotFoundError('Pull request not found');
    const id = multiRunId ?? (await repo.latestMultiRun(workspaceId, prId))?.id;
    const result = id ? await repo.readMultiRun(workspaceId, prId, id) : undefined;
    if (!result) throw new NotFoundError('Multi-agent run not found');
    return { ...result, pr_id: prId, pr_number: pull.number, agent_count: result.columns.length,
      ...multiRunTotals(result.columns), conflicts: computeConflicts(result.columns) };
  }

  async estimates(workspaceId: string) {
    return { agents: await this.container.reviewRepo.multiRunEstimates(workspaceId) };
  }
}
