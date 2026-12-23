import type { FastifyInstance } from 'fastify';
import { hasZodFastifySchemaValidationErrors, type ZodTypeProvider } from 'fastify-type-provider-zod';
import { AgentPerf, AgentStats, PerformancePeriodQuery, PerformanceHistoryQuery, PerformanceRuns } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { AgentPerformanceService } from './service.js';

export default async function agentPerformanceRoutes(fastify: FastifyInstance) {
  const app = fastify.withTypeProvider<ZodTypeProvider>();
  const service = new AgentPerformanceService(app.container);
  // This contract uses 400; leave other modules' existing 422 convention unchanged.
  app.setErrorHandler((error, _request, reply) => {
    if (hasZodFastifySchemaValidationErrors(error)) return reply.code(400).send({ error: { code: 'bad_request', message: 'Invalid performance request' } });
    throw error;
  });
  app.get('/agents/performance', { schema: { querystring: PerformancePeriodQuery, response: { 200: AgentPerf } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.dashboard(workspaceId, req.query);
  });
  app.get('/agents/:id/stats', { schema: { params: IdParams, querystring: PerformancePeriodQuery, response: { 200: AgentStats } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.stats(workspaceId, req.params.id, req.query);
  });
  app.get('/agents/:id/performance-runs', { schema: { params: IdParams, querystring: PerformanceHistoryQuery, response: { 200: PerformanceRuns } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    const { page, ...period } = req.query;
    return service.history(workspaceId, req.params.id, period, page);
  });
}
