import {
  ApiErrorSchema,
  ChangePasswordRequestSchema,
  DeleteAccountRequestSchema,
  MeSchema,
  PreferencesSchema,
  UpdatePreferencesRequestSchema,
  UpdateProfileRequestSchema,
} from '@synclab/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { UsersService } from './users.service.js';

export type UsersRoutesOptions = { users: UsersService };

const errors = { 400: ApiErrorSchema, 401: ApiErrorSchema, 429: ApiErrorSchema };

export const usersRoutes: FastifyPluginAsyncZod<UsersRoutesOptions> = async (app, { users }) => {
  const tags = ['me'];

  app.get(
    '/me',
    { schema: { tags, summary: 'My profile', response: { 200: MeSchema, ...errors } } },
    (req) => users.me(req.userId),
  );

  app.patch(
    '/me',
    {
      schema: {
        tags,
        summary: 'Update display name or avatar color',
        body: UpdateProfileRequestSchema,
        response: { 200: MeSchema, ...errors },
      },
    },
    (req) => users.updateProfile(req.userId, req.body),
  );

  app.delete(
    '/me',
    {
      schema: {
        tags,
        summary: 'Delete my account; owned rooms are transferred or deleted',
        body: DeleteAccountRequestSchema,
        response: {
          200: z.object({ transferred: z.number().int(), deleted: z.number().int() }),
          ...errors,
        },
      },
    },
    (req) =>
      users.deleteAccount(req.userId, req.body, { viaClerkSession: req.authVia === 'clerk' }),
  );

  app.post(
    '/me/password',
    {
      schema: {
        tags,
        summary: 'Change password; other sessions are signed out',
        body: ChangePasswordRequestSchema,
        response: { 204: z.null(), ...errors },
      },
    },
    async (req, reply) => {
      await users.changePassword(req.userId, req.body);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/me/preferences',
    {
      schema: {
        tags,
        summary: 'Theme, accent and editor settings',
        response: { 200: PreferencesSchema, ...errors },
      },
    },
    (req) => users.preferences(req.userId),
  );

  app.patch(
    '/me/preferences',
    {
      schema: {
        tags,
        summary: 'Update preferences',
        body: UpdatePreferencesRequestSchema,
        response: { 200: PreferencesSchema, ...errors },
      },
    },
    (req) => users.updatePreferences(req.userId, req.body),
  );
};
