import type { CookieSerializeOptions } from '@fastify/cookie';
import {
  ApiErrorSchema,
  AUTH_COOKIES,
  AuthResponseSchema,
  CSRF_HEADER,
  LoginRequestSchema,
  RegisterRequestSchema,
} from '@synclab/shared';
import type { FastifyReply, FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Config } from '../../config.js';
import { forbidden, unauthorized } from '../../lib/errors.js';
import type { AuthService, Session } from './auth.service.js';
import { randomToken } from './tokens.js';

export type AuthRoutesOptions = { auth: AuthService; config: Config };

const REFRESH_PATH = '/api/auth';

function cookieBase(config: Config): CookieSerializeOptions {
  return { secure: config.cookieSecure, sameSite: 'strict' };
}

function setSessionCookies(reply: FastifyReply, session: Session, config: Config): void {
  reply.setCookie(AUTH_COOKIES.refresh, session.refreshToken, {
    ...cookieBase(config),
    httpOnly: true,
    path: REFRESH_PATH,
    expires: session.refreshExpiresAt,
  });
  // Double-submit CSRF token: readable by the SPA, echoed in the x-csrf-token header.
  reply.setCookie(AUTH_COOKIES.csrf, randomToken(18), {
    ...cookieBase(config),
    httpOnly: false,
    path: '/',
    expires: session.refreshExpiresAt,
  });
}

function clearSessionCookies(reply: FastifyReply, config: Config): void {
  reply.clearCookie(AUTH_COOKIES.refresh, { ...cookieBase(config), path: REFRESH_PATH });
  reply.clearCookie(AUTH_COOKIES.csrf, { ...cookieBase(config), path: '/' });
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Cookie-authenticated endpoints require the CSRF header to match the CSRF cookie. */
function assertCsrf(req: FastifyRequest): void {
  const header = req.headers[CSRF_HEADER];
  const cookie = req.cookies[AUTH_COOKIES.csrf];
  if (typeof header !== 'string' || !cookie || !safeEqual(header, cookie)) {
    throw forbidden(
      'This request could not be verified. Reload the page and try again.',
      'csrf_failed',
    );
  }
}

function sessionBody(session: Session, config: Config) {
  return {
    accessToken: session.accessToken,
    expiresIn: config.accessTokenTtlSec,
    user: session.user,
  };
}

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (
  app,
  { auth, config },
) => {
  const authRateLimit = {
    rateLimit: { max: config.limits.authRatePerMin, timeWindow: '1 minute' },
  };
  const errors = {
    400: ApiErrorSchema,
    401: ApiErrorSchema,
    403: ApiErrorSchema,
    409: ApiErrorSchema,
    429: ApiErrorSchema,
  };

  app.post(
    '/register',
    {
      config: authRateLimit,
      schema: {
        tags: ['auth'],
        summary: 'Create an account and start a session',
        body: RegisterRequestSchema,
        response: { 201: AuthResponseSchema, ...errors },
      },
    },
    async (req, reply) => {
      const session = await auth.register(req.body, req.headers['user-agent']);
      setSessionCookies(reply, session, config);
      return reply.code(201).send(sessionBody(session, config));
    },
  );

  app.post(
    '/login',
    {
      config: authRateLimit,
      schema: {
        tags: ['auth'],
        summary: 'Verify credentials, return an access token and set the refresh cookie',
        body: LoginRequestSchema,
        response: { 200: AuthResponseSchema, ...errors },
      },
    },
    async (req, reply) => {
      const session = await auth.login(req.body, req.headers['user-agent']);
      setSessionCookies(reply, session, config);
      return sessionBody(session, config);
    },
  );

  app.post(
    '/refresh',
    {
      // Refresh runs on every page load; it is cookie + CSRF protected, not a password guess, so it
      // gets a looser limit than sign-in.
      config: { rateLimit: { max: config.limits.refreshRatePerMin, timeWindow: '1 minute' } },
      schema: {
        tags: ['auth'],
        summary: 'Rotate the refresh token (cookie + CSRF header) and return a new access token',
        response: { 200: AuthResponseSchema, ...errors },
      },
    },
    async (req, reply) => {
      assertCsrf(req);
      const raw = req.cookies[AUTH_COOKIES.refresh];
      if (!raw) throw unauthorized('Your session has ended. Sign in again.', 'session_expired');
      try {
        const session = await auth.refresh(raw, req.headers['user-agent']);
        setSessionCookies(reply, session, config);
        return sessionBody(session, config);
      } catch (err) {
        clearSessionCookies(reply, config);
        throw err;
      }
    },
  );

  app.post(
    '/logout',
    {
      schema: {
        tags: ['auth'],
        summary: 'Revoke the refresh token family and clear cookies',
        response: { 204: z.null(), 403: ApiErrorSchema },
      },
    },
    async (req, reply) => {
      assertCsrf(req);
      const raw = req.cookies[AUTH_COOKIES.refresh];
      if (raw) await auth.logout(raw);
      clearSessionCookies(reply, config);
      return reply.code(204).send(null);
    },
  );
};
