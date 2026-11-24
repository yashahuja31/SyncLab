import {
  ApiErrorSchema,
  CreateRoomRequestSchema,
  InvitePreviewSchema,
  InviteResponseSchema,
  JoinRoomRequestSchema,
  MemberParamsSchema,
  MemberSchema,
  RenameRoomRequestSchema,
  RoomDetailSchema,
  RoomIdParamsSchema,
  RoomSummarySchema,
  UpdateMemberRequestSchema,
} from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RoomsService } from './rooms.service.js';

export type RoomsRoutesOptions = { rooms: RoomsService };

const errors = {
  400: ApiErrorSchema,
  401: ApiErrorSchema,
  403: ApiErrorSchema,
  404: ApiErrorSchema,
  409: ApiErrorSchema,
  429: ApiErrorSchema,
};

/** Room, membership and invite routes. All require authentication (added by the parent scope). */
export const roomsRoutes: FastifyPluginAsyncZod<RoomsRoutesOptions> = async (app, { rooms }) => {
  const tags = ['rooms'];

  app.get(
    '/rooms',
    {
      schema: {
        tags,
        summary: 'List rooms I belong to',
        response: { 200: z.array(RoomSummarySchema), ...errors },
      },
    },
    (req) => rooms.list(req.userId),
  );

  app.post(
    '/rooms',
    {
      schema: {
        tags,
        summary: 'Create a room with a starter template',
        body: CreateRoomRequestSchema,
        response: { 201: RoomDetailSchema, ...errors },
      },
    },
    async (req, reply) => reply.code(201).send(await rooms.create(req.userId, req.body)),
  );

  app.get(
    '/rooms/:id',
    {
      schema: {
        tags,
        summary: 'Read a room',
        params: RoomIdParamsSchema,
        response: { 200: RoomDetailSchema, ...errors },
      },
    },
    (req) => rooms.get(req.params.id, req.userId),
  );

  app.patch(
    '/rooms/:id',
    {
      schema: {
        tags,
        summary: 'Rename a room (owner)',
        params: RoomIdParamsSchema,
        body: RenameRoomRequestSchema,
        response: { 200: RoomDetailSchema, ...errors },
      },
    },
    (req) => rooms.rename(req.params.id, req.userId, req.body.name),
  );

  app.delete(
    '/rooms/:id',
    {
      schema: {
        tags,
        summary: 'Delete a room (owner)',
        params: RoomIdParamsSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (req, reply) => {
      await rooms.delete(req.params.id, req.userId);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/rooms/:id/join',
    {
      schema: {
        tags,
        summary: 'Join a room with its invite code',
        params: RoomIdParamsSchema,
        body: JoinRoomRequestSchema,
        response: { 200: RoomDetailSchema, ...errors },
      },
    },
    (req) => rooms.join(req.params.id, req.userId, req.body.inviteCode),
  );

  app.post(
    '/rooms/:id/leave',
    {
      schema: {
        tags,
        summary: 'Leave a room',
        params: RoomIdParamsSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (req, reply) => {
      await rooms.leave(req.params.id, req.userId);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/invites/:code',
    {
      schema: {
        tags,
        summary: 'Preview the room behind an invite code',
        params: z.object({ code: z.string().max(64) }),
        response: { 200: InvitePreviewSchema, ...errors },
      },
    },
    (req) => rooms.previewInvite(req.params.code, req.userId),
  );

  app.get(
    '/rooms/:id/members',
    {
      schema: {
        tags,
        summary: 'List members (any member)',
        params: RoomIdParamsSchema,
        response: { 200: z.array(MemberSchema), ...errors },
      },
    },
    (req) => rooms.listMembers(req.params.id, req.userId),
  );

  app.patch(
    '/rooms/:id/members/:userId',
    {
      schema: {
        tags,
        summary: "Change a member's role (owner). Live connections are updated immediately.",
        params: MemberParamsSchema,
        body: UpdateMemberRequestSchema,
        response: { 200: MemberSchema, ...errors },
      },
    },
    (req) => rooms.updateMember(req.params.id, req.userId, req.params.userId, req.body.role),
  );

  app.delete(
    '/rooms/:id/members/:userId',
    {
      schema: {
        tags,
        summary: 'Remove a member (owner). Their live connections are closed with 4403.',
        params: MemberParamsSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (req, reply) => {
      await rooms.removeMember(req.params.id, req.userId, req.params.userId);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/rooms/:id/invite/regenerate',
    {
      schema: {
        tags,
        summary: 'Issue a new invite code (owner); the old one stops working',
        params: RoomIdParamsSchema,
        response: { 200: InviteResponseSchema, ...errors },
      },
    },
    async (req) => ({ inviteCode: await rooms.regenerateInvite(req.params.id, req.userId) }),
  );

  app.delete(
    '/rooms/:id/invite',
    {
      schema: {
        tags,
        summary: 'Revoke the invite code (owner)',
        params: RoomIdParamsSchema,
        response: { 200: InviteResponseSchema, ...errors },
      },
    },
    async (req) => {
      await rooms.revokeInvite(req.params.id, req.userId);
      return { inviteCode: null };
    },
  );
};
