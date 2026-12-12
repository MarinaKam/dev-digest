import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { BriefView } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { BRIEF_RATE_LIMIT } from './constants.js';
import { BriefService } from './service.js';

/**
 * PR Brief module.
 *   GET  /pulls/:id/brief -> the stored brief, or `generating` / `none`; no model call
 *   POST /pulls/:id/brief -> generate (or join the running generation) and return the view
 */
export default async function briefRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new BriefService(app.container, app.log);

  app.get('/pulls/:id/brief', { schema: { params: IdParams, response: { 200: BriefView } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.view(workspaceId, req.params.id);
  });

  app.post(
    '/pulls/:id/brief',
    { schema: { params: IdParams, response: { 200: BriefView } }, config: { rateLimit: BRIEF_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.generate(workspaceId, req.params.id, req.log);
    },
  );
}
