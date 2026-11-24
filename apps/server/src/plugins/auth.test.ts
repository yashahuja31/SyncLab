import type { FastifyReply, FastifyRequest } from 'fastify';
import { SignJWT } from 'jose';
import { describe, expect, it, vi } from 'vitest';
import { AppError } from '../lib/errors.js';
import type { ClerkAccounts } from '../modules/auth/clerk.js';
import { createAccessTokenService, InvalidTokenError } from '../modules/auth/tokens.js';
import { bearerToken, createAuthenticate, createTokenResolver } from './auth.js';

const SECRET = 'unit-test-secret-that-is-at-least-32-chars';
const tokens = createAccessTokenService(SECRET, 60);

const b64 = (v: object) => Buffer.from(JSON.stringify(v)).toString('base64url');
/** A token whose header claims the given algorithm; the signature is irrelevant for routing. */
const withAlg = (alg: string) => `${b64({ alg, typ: 'JWT' })}.${b64({ sub: 'user_x' })}.c2ln`;

function fakeClerk(result: Promise<string> = Promise.resolve('local-from-clerk')) {
  const resolve = vi.fn((_token: string) => result);
  return { clerk: { resolve } as unknown as ClerkAccounts, resolve };
}

describe('createTokenResolver', () => {
  it('verifies HS256 tokens locally even when Clerk is configured', async () => {
    const { clerk, resolve } = fakeClerk();
    const run = createTokenResolver(tokens, clerk);
    expect(await run(await tokens.sign('user-1'))).toBe('user-1');
    expect(resolve).not.toHaveBeenCalled();
  });

  it('sends RS256 tokens to Clerk when Clerk is configured', async () => {
    const { clerk, resolve } = fakeClerk();
    const token = withAlg('RS256');
    expect(await createTokenResolver(tokens, clerk)(token)).toBe('local-from-clerk');
    expect(resolve).toHaveBeenCalledWith(token);
  });

  it('sends tokens without a readable header to Clerk, which rejects them', async () => {
    const { clerk, resolve } = fakeClerk(Promise.reject(new InvalidTokenError('invalid')));
    await expect(createTokenResolver(tokens, clerk)('not-a-jwt')).rejects.toBeInstanceOf(
      InvalidTokenError,
    );
    expect(resolve).toHaveBeenCalledWith('not-a-jwt');
  });

  it('rejects non-HS256 tokens locally when Clerk is not configured', async () => {
    const run = createTokenResolver(tokens, null);
    await expect(run(withAlg('RS256'))).rejects.toMatchObject({ reason: 'invalid' });
    await expect(run('garbage')).rejects.toMatchObject({ reason: 'invalid' });
  });

  it('does not let an HS256 token signed with another key through either path', async () => {
    const { clerk, resolve } = fakeClerk();
    const forged = await new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('synclab')
      .setAudience('synclab-api')
      .setExpirationTime('1m')
      .sign(new TextEncoder().encode('another-secret-that-is-long-enough-xyz'));
    await expect(createTokenResolver(tokens, clerk)(forged)).rejects.toMatchObject({
      reason: 'invalid',
    });
    expect(resolve).not.toHaveBeenCalled();
  });
});

describe('createAuthenticate', () => {
  const request = (authorization?: string) => {
    const warn = vi.fn();
    const req = {
      headers: authorization ? { authorization } : {},
      log: { warn },
      userId: '',
    } as unknown as FastifyRequest;
    return { req, warn };
  };
  const reply = {} as FastifyReply;
  const failure = async (p: Promise<void>) => {
    const err = await p.then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(AppError);
    return err as AppError;
  };

  it('sets the user id from the resolver', async () => {
    const { req } = request('Bearer abc');
    await createAuthenticate(() => Promise.resolve('user-42'))(req, reply);
    expect(req.userId).toBe('user-42');
  });

  it('maps a missing token, an expired token and an invalid token to distinct 401 codes', async () => {
    const auth = createAuthenticate((t) =>
      Promise.reject(new InvalidTokenError(t === 'old' ? 'expired' : 'invalid')),
    );
    const missing = await failure(auth(request().req, reply));
    expect([missing.statusCode, missing.code]).toEqual([401, 'missing_token']);
    const expired = await failure(auth(request('Bearer old').req, reply));
    expect([expired.statusCode, expired.code]).toEqual([401, 'token_expired']);
    const invalid = await failure(auth(request('Bearer bad').req, reply));
    expect([invalid.statusCode, invalid.code]).toEqual([401, 'invalid_token']);
  });

  it('turns unexpected resolver errors (e.g. Clerk API down) into invalid_token and logs them', async () => {
    const { req, warn } = request('Bearer xyz');
    const boom = new Error('clerk unreachable');
    const err = await failure(createAuthenticate(() => Promise.reject(boom))(req, reply));
    expect([err.statusCode, err.code]).toEqual([401, 'invalid_token']);
    expect(warn).toHaveBeenCalledWith({ err: boom }, 'token resolution failed');
  });

  it('does not log ordinary invalid tokens', async () => {
    const { req, warn } = request('Bearer xyz');
    await failure(
      createAuthenticate(() => Promise.reject(new InvalidTokenError('invalid')))(req, reply),
    );
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('bearerToken', () => {
  it('accepts any casing of the scheme and rejects other schemes or empty tokens', () => {
    expect(bearerToken('Bearer abc')).toBe('abc');
    expect(bearerToken('bearer abc')).toBe('abc');
    expect(bearerToken('Basic abc')).toBeUndefined();
    expect(bearerToken('Bearer ')).toBeUndefined();
    expect(bearerToken(undefined)).toBeUndefined();
  });
});
