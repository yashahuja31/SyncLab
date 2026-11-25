import {
  ApiErrorSchema,
  ExecuteRequestSchema,
  ExecuteResponseSchema,
  ExecutionListSchema,
  ExecutionSchema,
  JobIdParamsSchema,
  RoomIdParamsSchema,
} from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { ExecutionsService } from './executions.service.js';

export type ExecutionsRoutesOptions = { executions: ExecutionsService; ratePerMin: number };

const tags = ['execution'];
const errors = {
  400: ApiErrorSchema,
  401: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  409: ApiErrorSchema,
  429: ApiErrorSchema,
};

export const executionsRoutes: FastifyPluginAsyncZod<ExecutionsRoutesOptions> = async (
  app,
  { executions, ratePerMin },
) => {
  app.post(
    '/rooms/:id/execute',
    {
      config: { rateLimit: { max: ratePerMin, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Run the code in a sandbox',
        description:
          'Editors and owners only. Validates language and size limits, admits at most one unfinished ' +
          'run per user (409 `run_in_progress`) and MAX_QUEUED_JOBS_PER_ROOM per room (429 ' +
          '`room_queue_full`), then queues the job and answers 202. Progress and the result are pushed ' +
          'to every member over `/events/:roomId` as `execution` events.',
        params: RoomIdParamsSchema,
        body: ExecuteRequestSchema,
        response: { 202: ExecuteResponseSchema, ...errors },
      },
    },
    async (req, reply) => {
      const result = await executions.enqueue(req.params.id, req.userId, req.body);
      return reply.code(202).send(result);
    },
  );

  app.get(
    '/rooms/:id/executions',
    {
      schema: {
        tags,
        summary: 'Recent runs in a room, newest first',
        description: 'Runs are kept for EXECUTION_RETENTION_SEC (default one hour).',
        params: RoomIdParamsSchema,
        response: { 200: ExecutionListSchema, ...errors },
      },
    },
    (req) => executions.list(req.params.id, req.userId),
  );

  app.get(
    '/executions/:jobId',
    {
      schema: {
        tags,
        summary: 'One run',
        description: '404 when the run expired or belongs to a room you are not a member of.',
        params: JobIdParamsSchema,
        response: { 200: ExecutionSchema, ...errors },
      },
    },
    (req) => executions.get(req.params.jobId, req.userId),
  );
};
