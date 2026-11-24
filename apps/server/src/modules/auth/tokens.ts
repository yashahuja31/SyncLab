import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';

const ISSUER = 'synclab';
const AUDIENCE = 'synclab-api';

export type AccessTokenService = {
  sign(userId: string): Promise<string>;
  /** Returns the user id, or throws an InvalidTokenError describing why the token was rejected. */
  verify(token: string): Promise<string>;
  ttlSec: number;
};

export class InvalidTokenError extends Error {
  constructor(readonly reason: 'expired' | 'invalid') {
    super(reason === 'expired' ? 'Access token expired' : 'Access token invalid');
  }
}

export function createAccessTokenService(secret: string, ttlSec: number): AccessTokenService {
  const key = new TextEncoder().encode(secret);
  return {
    ttlSec,
    sign: (userId) =>
      new SignJWT({ typ: 'access' })
        .setProtectedHeader({ alg: 'HS256' })
        .setSubject(userId)
        .setIssuer(ISSUER)
        .setAudience(AUDIENCE)
        .setIssuedAt()
        .setJti(randomUUID())
        .setExpirationTime(`${ttlSec}s`)
        .sign(key),
    verify: async (token) => {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: ISSUER,
          audience: AUDIENCE,
          algorithms: ['HS256'],
        });
        if (payload.typ !== 'access' || typeof payload.sub !== 'string') {
          throw new InvalidTokenError('invalid');
        }
        return payload.sub;
      } catch (err) {
        if (err instanceof InvalidTokenError) throw err;
        if (err instanceof joseErrors.JWTExpired) throw new InvalidTokenError('expired');
        throw new InvalidTokenError('invalid');
      }
    },
  };
}

/** 256-bit random token, URL-safe. Used for refresh tokens, CSRF tokens and WS tickets. */
export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString('base64url');
}

export function sha256Hex(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Invite codes: 12 URL-safe characters (72 bits). */
export function newInviteCode(): string {
  return randomBytes(9).toString('base64url');
}
