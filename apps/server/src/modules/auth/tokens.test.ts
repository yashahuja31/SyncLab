import { SignJWT } from 'jose';
import { describe, expect, it } from 'vitest';
import {
  createAccessTokenService,
  InvalidTokenError,
  newInviteCode,
  randomToken,
  sha256Hex,
} from './tokens.js';

const SECRET = 'unit-test-secret-that-is-at-least-32-chars';

describe('access tokens', () => {
  it('round-trips the user id', async () => {
    const svc = createAccessTokenService(SECRET, 60);
    expect(await svc.verify(await svc.sign('user-1'))).toBe('user-1');
  });

  it('rejects tokens signed with another key', async () => {
    const other = createAccessTokenService('a-completely-different-secret-value-here', 60);
    const svc = createAccessTokenService(SECRET, 60);
    await expect(svc.verify(await other.sign('user-1'))).rejects.toMatchObject({
      reason: 'invalid',
    });
  });

  it('reports expiry distinctly', async () => {
    const svc = createAccessTokenService(SECRET, 60);
    const expired = await new SignJWT({ typ: 'access' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('synclab')
      .setAudience('synclab-api')
      .setIssuedAt(Math.floor(Date.now() / 1000) - 120)
      .setExpirationTime(Math.floor(Date.now() / 1000) - 60)
      .sign(new TextEncoder().encode(SECRET));
    await expect(svc.verify(expired)).rejects.toMatchObject({ reason: 'expired' });
  });

  it('rejects tokens of another type or with alg none', async () => {
    const svc = createAccessTokenService(SECRET, 60);
    const wrongType = await new SignJWT({ typ: 'refresh' })
      .setProtectedHeader({ alg: 'HS256' })
      .setSubject('user-1')
      .setIssuer('synclab')
      .setAudience('synclab-api')
      .setExpirationTime('1m')
      .sign(new TextEncoder().encode(SECRET));
    await expect(svc.verify(wrongType)).rejects.toBeInstanceOf(InvalidTokenError);
    const header = Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ sub: 'user-1', typ: 'access' })).toString(
      'base64url',
    );
    await expect(svc.verify(`${header}.${body}.`)).rejects.toMatchObject({ reason: 'invalid' });
  });
});

describe('random values', () => {
  it('produces unique URL-safe tokens and stable hashes', () => {
    const a = randomToken();
    expect(a).toMatch(/^[\w-]{43}$/);
    expect(randomToken()).not.toBe(a);
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(newInviteCode()).toMatch(/^[\w-]{12}$/);
  });
});
