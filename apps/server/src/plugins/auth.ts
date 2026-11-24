import type { FastifyReply, FastifyRequest } from 'fastify';
import { unauthorized } from '../lib/errors.js';
import { InvalidTokenError, type AccessTokenService } from '../modules/auth/tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the authenticate pre-handler; empty string on unauthenticated routes. */
    userId: string;
  }
}

export function bearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/** Pre-handler that requires a valid access token in the Authorization header. */
export function createAuthenticate(tokens: AccessTokenService) {
  return async function authenticate(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw unauthorized('Sign in to continue.', 'missing_token');
    try {
      req.userId = await tokens.verify(token);
    } catch (err) {
      if (err instanceof InvalidTokenError && err.reason === 'expired') {
        throw unauthorized('Your session expired. Refreshing…', 'token_expired');
      }
      throw unauthorized('Sign in to continue.', 'invalid_token');
    }
  };
}
