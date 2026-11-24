import { ApiErrorSchema, RoomIdParamsSchema, WsTicketResponseSchema } from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import type { RoomsService } from '../rooms/rooms.service.js';
import type { TicketStore } from './tickets.js';

export type SyncRoutesOptions = { rooms: RoomsService; tickets: TicketStore };

export const syncRoutes: FastifyPluginAsyncZod<SyncRoutesOptions> = async (
  app,
  { rooms, tickets },
) => {
  app.post(
    '/rooms/:id/ws-ticket',
    {
      schema: {
        tags: ['realtime'],
        summary: 'Issue a single-use ticket for /ws/:roomId or /events/:roomId',
        description:
          'The ticket expires after WS_TICKET_TTL_SEC (default 30 s) and is bound to the caller, the room and ' +
          'their current role. Open `/ws/:roomId?ticket=…` or `/events/:roomId?ticket=…` with it. Failed ' +
          'authorization closes the socket with 4401 (unauthenticated) or 4403 (forbidden).',
        params: RoomIdParamsSchema,
        response: {
          200: WsTicketResponseSchema,
          401: ApiErrorSchema,
          403: ApiErrorSchema,
          404: ApiErrorSchema,
        },
      },
    },
    async (req) => {
      const membership = await rooms.requireRole(req.params.id, req.userId);
      const ticket = await tickets.issue(membership);
      return { ticket, expiresIn: tickets.ttlSec };
    },
  );
};
