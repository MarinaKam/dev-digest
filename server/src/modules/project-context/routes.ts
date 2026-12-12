import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { ContextDocQuery, SaveContextDocInput } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { REINDEX_RATE_LIMIT } from './constants.js';
import { ProjectContextService } from './service.js';

/**
 * Project Context module. `:id` is the repo. No route creates, renames or
 * deletes a document (AC-29).
 *   GET /repos/:id/context              -> the listed documents
 *   GET /repos/:id/context/file?path=   -> one document with its text
 *   PUT /repos/:id/context/file         -> replace the text of a listed document
 *   POST /repos/:id/context/reindex     -> sync the clone with GitHub (replaces local
 *                                          edits), queue an index refresh, return the list
 */
export default async function projectContextRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new ProjectContextService(app.container, app.log);

  app.get('/repos/:id/context', { schema: { params: IdParams } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.list(workspaceId, req.params.id);
  });

  app.get('/repos/:id/context/file', { schema: { params: IdParams, querystring: ContextDocQuery } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getFile(workspaceId, req.params.id, req.query.path);
  });

  app.put('/repos/:id/context/file', { schema: { params: IdParams, body: SaveContextDocInput } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.save(workspaceId, req.params.id, req.body.path, req.body.content);
  });

  app.post(
    '/repos/:id/context/reindex',
    { schema: { params: IdParams }, config: { rateLimit: REINDEX_RATE_LIMIT } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.reindex(workspaceId, req.params.id);
    },
  );
}
