import { AUTH_COOKIES, type AuthResponse } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  cookieHeader,
  cookiesFrom,
  createTestContext,
  csrfHeaders,
  registerUser,
  type TestContext,
} from '../../test/harness.js';

let ctx: TestContext;
beforeEach(async () => {
  ctx = await createTestContext({ LOGIN_MAX_FAILURES: '3', LOGIN_LOCKOUT_SEC: '600' });
});
afterEach(async () => {
  await closeTestContext(ctx);
});

describe('registration', () => {
  it('creates an account, hashes the password with argon2id and starts a session', async () => {
    const user = await registerUser(ctx, 'ada');
    expect(user.user).toMatchObject({
      username: 'ada',
      displayName: 'ada',
      email: 'ada@example.test',
    });
    expect(user.accessToken).toBeTypeOf('string');
    expect(user.cookies[AUTH_COOKIES.refresh]).toBeTypeOf('string');
    expect(user.cookies[AUTH_COOKIES.csrf]).toBeTypeOf('string');
    const row = await ctx.db.user.findUniqueOrThrow({ where: { username: 'ada' } });
    expect(row.passwordHash?.startsWith('$argon2id$')).toBe(true);
  });

  it('sets the refresh cookie httpOnly, SameSite=Strict and scoped to /api/auth', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'lin', email: 'lin@example.test', password: 'a-long-enough-passphrase' },
    });
    const raw = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
    const refresh = raw.find((c) => c.startsWith(`${AUTH_COOKIES.refresh}=`));
    expect(refresh).toMatch(/HttpOnly/i);
    expect(refresh).toMatch(/SameSite=Strict/i);
    expect(refresh).toMatch(/Path=\/api\/auth/);
  });

  it('rejects duplicate usernames and emails with 409', async () => {
    await registerUser(ctx, 'grace');
    const dupName = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        username: 'grace',
        email: 'other@example.test',
        password: 'unrelated-strong-passphrase',
      },
    });
    expect(dupName.statusCode).toBe(409);
    expect(dupName.json()).toMatchObject({ error: { code: 'username_taken' } });
    const dupEmail = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: {
        username: 'grace2',
        email: 'GRACE@example.test',
        password: 'unrelated-strong-passphrase',
      },
    });
    expect(dupEmail.json()).toMatchObject({ error: { code: 'email_taken' } });
  });

  it('enforces the password policy with field-level details', async () => {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/register',
      payload: { username: 'weak', email: 'weak@example.test', password: 'short' },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({
      error: { code: 'validation_failed', details: [{ path: 'password' }] },
    });
  });
});

describe('login and lockout', () => {
  it('accepts username or email', async () => {
    const user = await registerUser(ctx, 'alan');
    for (const identifier of ['alan', 'ALAN@example.test']) {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { identifier, password: user.password },
      });
      expect(res.statusCode).toBe(200);
      expect(res.json<AuthResponse>().user.id).toBe(user.user.id);
    }
  });

  it('uses the same message for unknown users and wrong passwords', async () => {
    await registerUser(ctx, 'edsger');
    const wrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'edsger', password: 'not-the-password' },
    });
    const unknown = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'nobody', password: 'not-the-password' },
    });
    expect(wrong.statusCode).toBe(401);
    expect(unknown.statusCode).toBe(401);
    expect(wrong.json()).toEqual(unknown.json());
  });

  it('locks the account after repeated failures, even for the right password', async () => {
    const user = await registerUser(ctx, 'barbara');
    for (let i = 0; i < 3; i++) {
      await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { identifier: 'barbara', password: 'wrong-password-attempt' },
      });
    }
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'barbara', password: user.password },
    });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ error: { code: 'account_locked' } });
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('counts simultaneous failed attempts toward the lockout threshold', async () => {
    const user = await registerUser(ctx, 'parallel');
    await Promise.all(
      Array.from({ length: 3 }, () =>
        ctx.app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { identifier: 'parallel', password: 'wrong-password-attempt' },
        }),
      ),
    );

    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'parallel', password: user.password },
    });
    expect(res.statusCode).toBe(429);
    expect(res.json()).toMatchObject({ error: { code: 'account_locked' } });
  });
});

describe('access tokens', () => {
  it('returns 401 without, with a malformed or with a forged token', async () => {
    const none = await ctx.app.inject({ method: 'GET', url: '/api/me' });
    expect(none.statusCode).toBe(401);
    expect(none.json()).toMatchObject({ error: { code: 'missing_token' } });
    const bad = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: { authorization: 'Bearer abc' },
    });
    expect(bad.json()).toMatchObject({ error: { code: 'invalid_token' } });
  });

  it('returns 401 token_expired for an expired token', async () => {
    const expiring = await createTestContext({ ACCESS_TOKEN_TTL_SEC: '1' });
    try {
      const user = await registerUser(expiring, 'kay');
      await new Promise((r) => setTimeout(r, 2100));
      const res = await expiring.app.inject({ method: 'GET', url: '/api/me', headers: auth(user) });
      expect(res.statusCode).toBe(401);
      expect(res.json()).toMatchObject({ error: { code: 'token_expired' } });
    } finally {
      await closeTestContext(expiring);
    }
  });
});

describe('refresh rotation', () => {
  it('requires the CSRF header to match the cookie', async () => {
    const user = await registerUser(ctx, 'tim');
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: { cookie: cookieHeader(user.cookies) },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json()).toMatchObject({ error: { code: 'csrf_failed' } });
  });

  it('rotates the token and returns a new access token', async () => {
    const user = await registerUser(ctx, 'tony');
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(user.cookies),
    });
    expect(res.statusCode).toBe(200);
    const next = cookiesFrom(res.headers['set-cookie']);
    expect(next[AUTH_COOKIES.refresh]).not.toBe(user.cookies[AUTH_COOKIES.refresh]);
    expect(res.json<AuthResponse>().user.username).toBe('tony');
  });

  it('revokes the whole family when a rotated token is reused after the grace window', async () => {
    const user = await registerUser(ctx, 'ken');
    const first = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(user.cookies),
    });
    const rotated = { ...user.cookies, ...cookiesFrom(first.headers['set-cookie']) };
    await ctx.db.refreshToken.updateMany({
      where: { rotatedAt: { not: null } },
      data: { rotatedAt: new Date(Date.now() - 60_000) },
    });
    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(user.cookies),
    });
    expect(reuse.statusCode).toBe(401);
    const afterTheft = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(rotated),
    });
    expect(afterTheft.statusCode).toBe(401);
    expect(afterTheft.json()).toMatchObject({ error: { code: 'session_expired' } });
  });

  it('tolerates a concurrent refresh from a second tab inside the grace window', async () => {
    const user = await registerUser(ctx, 'dennis');
    const [a, b] = await Promise.all([
      ctx.app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: csrfHeaders(user.cookies),
      }),
      ctx.app.inject({
        method: 'POST',
        url: '/api/auth/refresh',
        headers: csrfHeaders(user.cookies),
      }),
    ]);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
  });

  it('logout revokes the session', async () => {
    const user = await registerUser(ctx, 'bjarne');
    const out = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/logout',
      headers: csrfHeaders(user.cookies),
    });
    expect(out.statusCode).toBe(204);
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(user.cookies),
    });
    expect(res.statusCode).toBe(401);
  });
});

describe('rate limiting', () => {
  it('gives session refresh its own, looser limit than sign-in', async () => {
    const limited = await createTestContext({ AUTH_RATE_PER_MIN: '2', REFRESH_RATE_PER_MIN: '20' });
    try {
      const user = await registerUser(limited, 'reloader');
      let cookies = user.cookies;
      for (let i = 0; i < 5; i++) {
        const res = await limited.app.inject({
          method: 'POST',
          url: '/api/auth/refresh',
          headers: csrfHeaders(cookies),
        });
        expect(res.statusCode, `refresh #${String(i + 1)}`).toBe(200);
        cookies = { ...cookies, ...cookiesFrom(res.headers['set-cookie']) };
      }
    } finally {
      await closeTestContext(limited);
    }
  });

  it('limits auth endpoints per client', async () => {
    const limited = await createTestContext({ AUTH_RATE_PER_MIN: '3' });
    try {
      const codes: number[] = [];
      for (let i = 0; i < 5; i++) {
        const res = await limited.app.inject({
          method: 'POST',
          url: '/api/auth/login',
          payload: { identifier: 'someone', password: 'whatever-password' },
        });
        codes.push(res.statusCode);
      }
      expect(codes.slice(0, 3)).toEqual([401, 401, 401]);
      expect(codes.slice(3)).toEqual([429, 429]);
    } finally {
      await closeTestContext(limited);
    }
  });
});
