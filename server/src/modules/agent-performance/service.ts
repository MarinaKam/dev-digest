import type { AgentPerf, AgentStats, PerformancePeriodQuery, PerformanceRuns } from '@devdigest/shared';
import type { Container } from '../../platform/container.js';
import { NotFoundError } from '../../platform/errors.js';
import { performanceDashboard, performanceRows } from './helpers.js';

export class AgentPerformanceService {
  constructor(private readonly container: Container) {}
  async dashboard(workspaceId: string, period: PerformancePeriodQuery): Promise<AgentPerf> {
    return performanceDashboard(await this.container.agentPerformanceRepo.aggregate(workspaceId, period), period);
  }
  async stats(workspaceId: string, agentId: string, period: PerformancePeriodQuery): Promise<AgentStats> {
    const snapshot = await this.container.agentPerformanceRepo.aggregate(workspaceId, period, agentId);
    const entry = performanceRows(snapshot, period)[0];
    if (!entry?.row.agent_id) throw new NotFoundError('Agent not found');
    const { provider: _provider, model: _model, ...row } = entry.row;
    return { ...row, agent_id: entry.row.agent_id, trend: entry.points };
  }
  async history(workspaceId: string, agentId: string, period: PerformancePeriodQuery, page: number): Promise<PerformanceRuns> {
    const result = await this.container.agentPerformanceRepo.history(workspaceId, agentId, period, page);
    if (!result) throw new NotFoundError('Agent not found');
    return result;
  }
}
