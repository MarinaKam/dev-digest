import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { OnboardingGenerateAccepted, OnboardingView } from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { OnboardingService } from './service.js';

const RepoParams = z.object({ repoId: z.string().uuid() });

/**
 * Onboarding Tour module.
 *   GET  /repos/:repoId/onboarding           -> the page state with the stored tour
 *   POST /repos/:repoId/onboarding/generate  -> 202, the tour is built in the background
 */
export default async function onboardingRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new OnboardingService(app.container, app.log);

  app.get(
    '/repos/:repoId/onboarding',
    { schema: { params: RepoParams, response: { 200: OnboardingView } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.view(workspaceId, req.params.repoId);
    },
  );

  app.post(
    '/repos/:repoId/onboarding/generate',
    { schema: { params: RepoParams, response: { 202: OnboardingGenerateAccepted } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const { accepted } = await service.start(workspaceId, req.params.repoId);
      return reply.code(202).send(accepted);
    },
  );
}
