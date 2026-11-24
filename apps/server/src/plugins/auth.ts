import type { FastifyReply, FastifyRequest } from 'fastify';
import { decodeProtectedHeader } from 'jose';
import { unauthorized } from '../lib/errors.js';
import type { ClerkAccounts } from '../modules/auth/clerk.js';
import { InvalidTokenError, type AccessTokenService } from '../modules/auth/tokens.js';

declare module 'fastify' {
  interface FastifyRequest {
    /** Set by the authenticate pre-handler; empty string on unauthenticated routes. */
    userId: string;
    /** Which kind of token authenticated this request (SyncLab session or Clerk session). */
    authVia: 'local' | 'clerk';
  }
}

export function bearerToken(header: string | undefined): string | undefined {
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}

/** SyncLab's own access tokens are HS256; Clerk session tokens are RS256. */
export function isLocalToken(token: string): boolean {
  try {
    return decodeProtectedHeader(token).alg === 'HS256';
  } catch {
    return false;
  }
}

/**
 * Resolves the bearer token to a local user id: a SyncLab access token, or (when Clerk is
 * configured) a Clerk session token mapped onto a local account.
 */
export function createTokenResolver(tokens: AccessTokenService, clerk: ClerkAccounts | null) {
  return (token: string): Promise<string> => {
    if (isLocalToken(token) || !clerk) return tokens.verify(token);
    return clerk.resolve(token);
  };
}

/** Pre-handler that requires a valid access token in the Authorization header. */
export function createAuthenticate(resolve: (token: string) => Promise<string>) {
  return async function authenticate(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const token = bearerToken(req.headers.authorization);
    if (!token) throw unauthorized('Sign in to continue.', 'missing_token');
    try {
      req.userId = await resolve(token);
      req.authVia = isLocalToken(token) ? 'local' : 'clerk';
    } catch (err) {
      if (err instanceof InvalidTokenError && err.reason === 'expired') {
        throw unauthorized('Your session expired. Refreshing…', 'token_expired');
      }
      if (!(err instanceof InvalidTokenError)) req.log.warn({ err }, 'token resolution failed');
      throw unauthorized('Sign in to continue.', 'invalid_token');
    }
  };
}
