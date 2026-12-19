import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  EvalCase,
  EvalCaseDraft,
  EvalCaseInput,
  EvalCaseList,
  EvalCaseTrial,
  EvalDashboard,
  EvalRunDetail,
  EvalRunSummary,
  SaveEvalCaseInput,
  StartEvalRunInput,
} from '@devdigest/shared';
import { getContext } from '../_shared/context.js';
import { IdParams } from '../_shared/schemas.js';
import { EVAL_BODY_LIMIT_BYTES, EVAL_RATE_LIMIT_PER_MINUTE } from './constants.js';
import { EvalService } from './service.js';

/**
 * Eval module: cases, runs and the dashboard of an agent.
 *   GET    /findings/:id/eval-case-draft -> a case drafted from a decided finding; stores nothing
 *   GET    /agents/:id/eval-cases        -> { dataset_version, cases }
 *   POST   /agents/:id/eval-cases        -> create (201)
 *   PUT    /eval/cases/:id               -> edit
 *   DELETE /eval/cases/:id               -> delete
 *   POST   /agents/:id/eval-case-trials  -> test run of one unsaved case, stores nothing (202); 10 a minute
 *   GET    /eval/case-trials/:id         -> that test run, from memory
 *   POST   /agents/:id/eval-runs         -> start a run, answer with its summary (202); 10 a minute
 *   GET    /agents/:id/eval-runs         -> summaries, newest first
 *   GET    /eval/runs/:id                -> detail with its snapshot
 *   GET    /eval/dashboard               -> agents with their latest run, and the newest runs
 */
export default async function evalRoutes(appBase: FastifyInstance) {
  const app = appBase.withTypeProvider<ZodTypeProvider>();
  const service = new EvalService(app.container, app.log);
  const caseWrite = { bodyLimit: EVAL_BODY_LIMIT_BYTES } as const;
  const startRunLimit = { max: EVAL_RATE_LIMIT_PER_MINUTE, timeWindow: '1 minute' } as const;

  app.get('/findings/:id/eval-case-draft', { schema: { params: IdParams, response: { 200: EvalCaseDraft } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.draft(workspaceId, req.params.id);
  });

  app.get('/agents/:id/eval-cases', { schema: { params: IdParams, response: { 200: EvalCaseList } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listCases(workspaceId, req.params.id);
  });

  app.post(
    '/agents/:id/eval-cases',
    { ...caseWrite, schema: { params: IdParams, body: SaveEvalCaseInput, response: { 201: EvalCase } } },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const created = await service.createCase(workspaceId, req.params.id, req.body);
      reply.status(201);
      return created;
    },
  );

  app.put(
    '/eval/cases/:id',
    { ...caseWrite, schema: { params: IdParams, body: SaveEvalCaseInput, response: { 200: EvalCase } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      return service.updateCase(workspaceId, req.params.id, req.body);
    },
  );

  app.delete(
    '/eval/cases/:id',
    { schema: { params: IdParams, response: { 200: z.object({ ok: z.literal(true) }) } } },
    async (req) => {
      const { workspaceId } = await getContext(app.container, req);
      await service.deleteCase(workspaceId, req.params.id);
      return { ok: true as const };
    },
  );

  app.post(
    '/agents/:id/eval-case-trials',
    {
      ...caseWrite,
      schema: { params: IdParams, body: EvalCaseInput, response: { 202: EvalCaseTrial } },
      config: { rateLimit: startRunLimit },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const trial = await service.startTrial(workspaceId, req.params.id, req.body);
      reply.status(202);
      return trial;
    },
  );

  app.get('/eval/case-trials/:id', { schema: { params: IdParams, response: { 200: EvalCaseTrial } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getTrial(workspaceId, req.params.id);
  });

  app.post(
    '/agents/:id/eval-runs',
    {
      schema: { params: IdParams, body: StartEvalRunInput, response: { 202: EvalRunSummary } },
      config: { rateLimit: startRunLimit },
    },
    async (req, reply) => {
      const { workspaceId } = await getContext(app.container, req);
      const run = await service.startRun(workspaceId, req.params.id, req.body);
      reply.status(202);
      return run;
    },
  );

  app.get('/agents/:id/eval-runs', { schema: { params: IdParams, response: { 200: z.array(EvalRunSummary) } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.listRuns(workspaceId, req.params.id);
  });

  app.get('/eval/runs/:id', { schema: { params: IdParams, response: { 200: EvalRunDetail } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.getRun(workspaceId, req.params.id);
  });

  app.get('/eval/dashboard', { schema: { response: { 200: EvalDashboard } } }, async (req) => {
    const { workspaceId } = await getContext(app.container, req);
    return service.dashboard(workspaceId);
  });
}
