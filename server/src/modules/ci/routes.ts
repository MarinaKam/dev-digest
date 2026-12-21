import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { CiExport, CiRefreshResult, CiExportInput, CiInstallation, CiRun } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { CiService } from './service.js';

export default async function ciRoutes(app: FastifyInstance) {
  const api = app.withTypeProvider<ZodTypeProvider>();
  const service = new CiService(app.container);
  api.post('/agents/:id/export-ci', { schema: { params: IdParams, body: CiExportInput, response: { 200: CiExport } }, config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.exportCi(workspaceId, request.params.id, request.body);
  });
  api.get('/agents/:id/ci', { schema: { params: IdParams, response: { 200: z.array(CiInstallation) } } }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.installations(workspaceId, request.params.id);
  });
  api.get('/ci/installations', { schema: { response: { 200: z.array(CiInstallation) } } }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.installations(workspaceId);
  });
  api.get('/ci/runs', { schema: { response: { 200: z.array(CiRun) } } }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.runs(workspaceId);
  });
  api.post('/ci/refresh', { schema: { body: z.object({ installation_id: z.string().uuid() }), response: { 200: CiRefreshResult } }, config: { rateLimit: { max: 5, timeWindow: '1 minute' } } }, async (request) => {
    const { workspaceId } = await getContext(app.container, request);
    return service.refresh(workspaceId, request.body.installation_id);
  });
}
