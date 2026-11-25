import { z } from 'zod';
import { ROLES } from './constants.js';
import { ExecutionSchema } from './schemas/execution.js';

/**
 * Messages pushed by the server over `/events/:roomId`. The Yjs channel (`/ws/:roomId`) carries
 * only the standard y-protocols sync and awareness messages; everything else goes here.
 */
export const RoomEventSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('hello'), roomId: z.uuid(), userId: z.uuid(), role: z.enum(ROLES) }),
  z.object({ type: z.literal('member-joined'), userId: z.uuid() }),
  z.object({ type: z.literal('member-updated'), userId: z.uuid(), role: z.enum(ROLES) }),
  z.object({ type: z.literal('member-removed'), userId: z.uuid() }),
  z.object({ type: z.literal('room-renamed'), name: z.string() }),
  z.object({ type: z.literal('room-deleted') }),
  /** A run was queued, started or finished. Sent to every member of the room. */
  z.object({ type: z.literal('execution'), execution: ExecutionSchema }),
]);
export type RoomEvent = z.infer<typeof RoomEventSchema>;
