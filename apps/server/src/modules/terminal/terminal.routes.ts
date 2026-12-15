import {
  MAX_RUN_FILES,
  ProjectFileSchema,
  RoomIdParamsSchema,
  projectLayoutError,
} from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Config } from '../../config.js';
import { AppError, badRequest } from '../../lib/errors.js';
import type { RoomsService } from '../rooms/rooms.service.js';

const files = z.array(ProjectFileSchema).max(MAX_RUN_FILES);
const id = z.string().regex(/^[a-f0-9]{32}$/);
const command = z.discriminatedUnion('action', [
  z.object({ action: z.literal('open'), files, remotePreview: z.boolean().optional() }),
  z.object({ action: z.literal('sync'), id, files }),
  z.object({ action: z.literal('keepalive'), id }),
  z.object({ action: z.literal('export'), id }),
  z.object({ action: z.literal('close'), id }),
]);

export const terminalRoutes: FastifyPluginAsyncZod<{
  rooms: RoomsService;
  config: Config;
}> = async (app, { rooms, config }) => {
  app.post(
    '/rooms/:id/terminal',
    {
      schema: { params: RoomIdParamsSchema, body: command, tags: ['execution'] },
    },
    async (req, reply) => {
      const room = req.params.id;
      await rooms.requireRole(room, req.userId, 'editor');
      if (!config.terminalSecret)
        throw new AppError(
          503,
          'terminal_unavailable',
          'The project terminal is not configured on this server.',
        );
      const input = req.body;
      if ('files' in input) {
        const error = projectLayoutError(input.files.map((file) => file.path));
        if (error) throw badRequest(error);
        const size = input.files.reduce(
          (total, file) => total + Buffer.byteLength(file.content),
          0,
        );
        if (size > config.limits.maxSourceBytes)
          throw badRequest('The project exceeds the source size limit.', 'source_too_large');
      }
      let response: Response;
      try {
        response = await fetch(new URL('/' + input.action, config.terminalBrokerUrl), {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.timeout(25000),
          headers: {
            authorization: 'Bearer ' + config.terminalSecret,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ ...input, room, user: req.userId }),
        });
      } catch {
        throw new AppError(
          503,
          'terminal_unavailable',
          'The terminal service is offline. Start the terminal-broker Docker service.',
        );
      }
      if (!response.ok) {
        const error = (await response.json()) as { message?: string };
        throw new AppError(
          response.status,
          'terminal_error',
          error.message ?? 'Terminal unavailable.',
        );
      }
      return reply.header('cache-control', 'no-store').send(await response.json());
    },
  );
};
