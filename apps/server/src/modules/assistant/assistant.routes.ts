import {
  ApiErrorSchema,
  AssistantChatRequestSchema,
  AssistantChatResponseSchema,
  AssistantConnectionSummarySchema,
  AssistantConnectionViewSchema,
  AssistantSharingSchema,
  CreateAssistantConnectionSchema,
  RoomIdParamsSchema,
  UuidSchema,
} from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { AssistantService } from './assistant.service.js';

export type AssistantRoutesOptions = { assistant: AssistantService };

const ConnectionParamsSchema = z.object({ connectionId: UuidSchema });
const SharingParamsSchema = RoomIdParamsSchema.extend({ connectionId: UuidSchema });
const errors = {
  400: ApiErrorSchema,
  401: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  429: ApiErrorSchema,
  502: ApiErrorSchema,
  503: ApiErrorSchema,
  504: ApiErrorSchema,
};

export const assistantRoutes: FastifyPluginAsyncZod<AssistantRoutesOptions> = async (
  app,
  { assistant },
) => {
  const tags = ['assistant'];

  app.get(
    '/me/assistant-connections',
    {
      schema: {
        tags,
        summary: 'List my saved assistant connections without returning credentials',
        response: { 200: z.array(AssistantConnectionSummarySchema), ...errors },
      },
    },
    (req) => assistant.listOwnedConnections(req.userId),
  );

  app.get(
    '/rooms/:id/assistant/connections',
    {
      schema: {
        tags,
        summary: 'List assistant connections available to the current room member',
        params: RoomIdParamsSchema,
        response: { 200: z.array(AssistantConnectionViewSchema), ...errors },
      },
    },
    (req) => assistant.listConnections(req.params.id, req.userId),
  );

  app.put(
    '/rooms/:id/assistant/connections/:connectionId/sharing',
    {
      schema: {
        tags,
        summary: 'Share an owned assistant connection with a room or selected members',
        params: SharingParamsSchema,
        body: AssistantSharingSchema,
        response: { 200: z.array(AssistantConnectionViewSchema), ...errors },
      },
    },
    (req) => assistant.setSharing(req.params.id, req.userId, req.params.connectionId, req.body),
  );

  app.post(
    '/rooms/:id/assistant/chat',
    {
      bodyLimit: 512 * 1024,
      config: { rateLimit: { max: 20, timeWindow: '1 minute' } },
      schema: {
        tags,
        summary: 'Send project context and a prompt to an authorized assistant connection',
        params: RoomIdParamsSchema,
        body: AssistantChatRequestSchema,
        response: { 200: AssistantChatResponseSchema, ...errors },
      },
    },
    (req) => assistant.chat(req.params.id, req.userId, req.body),
  );

  app.post(
    '/me/assistant-connections',
    {
      schema: {
        tags,
        summary: 'Save a private, encrypted BYOK assistant connection',
        body: CreateAssistantConnectionSchema,
        response: { 201: AssistantConnectionViewSchema, ...errors },
      },
    },
    async (req, reply) =>
      reply.code(201).send(await assistant.createConnection(req.userId, req.body)),
  );

  app.delete(
    '/me/assistant-connections/:connectionId',
    {
      schema: {
        tags,
        summary: 'Delete a private assistant connection and its room grants',
        params: ConnectionParamsSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (req, reply) => {
      await assistant.deleteConnection(req.userId, req.params.connectionId);
      return reply.code(204).send(null);
    },
  );
};
