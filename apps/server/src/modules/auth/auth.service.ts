import { randomUUID } from 'node:crypto';
import type { LoginRequest, Me, RegisterRequest } from '@synclab/shared';
import { AVATAR_COLOR_COUNT } from '@synclab/shared';
import type { Config } from '../../config.js';
import type { User } from '../../generated/prisma/client.js';
import type { Db } from '../../lib/db.js';
import { conflict, tooManyRequests, unauthorized } from '../../lib/errors.js';
import { hashPassword, verifyAgainstDummy, verifyPassword } from './password.js';
import { randomToken, sha256Hex, type AccessTokenService } from './tokens.js';

/** Concurrent refreshes from two tabs within this window are treated as benign, not as reuse. */
export const REFRESH_REUSE_GRACE_MS = 10_000;

export type Session = {
  user: Me;
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
};

export function toMe(user: User): Me {
  return {
    id: user.id,
    username: user.username,
    displayName: user.displayName,
    avatarColor: user.avatarColor,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
    authProvider: user.clerkId ? 'clerk' : 'local',
  };
}

function pickAvatarColor(username: string): number {
  let h = 0;
  for (const ch of username) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % AVATAR_COLOR_COUNT;
}

const INVALID_CREDENTIALS = 'That username, email or password is incorrect.';

export class AuthService {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly tokens: AccessTokenService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async register(input: RegisterRequest, userAgent?: string): Promise<Session> {
    const existing = await this.db.user.findFirst({
      where: { OR: [{ username: input.username }, { email: input.email }] },
      select: { username: true },
    });
    if (existing) {
      throw existing.username === input.username
        ? conflict('That username is taken. Try another one.', 'username_taken')
        : conflict('An account with that email already exists. Sign in instead.', 'email_taken');
    }
    const user = await this.db.user.create({
      data: {
        username: input.username,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        displayName: input.displayName ?? input.username,
        avatarColor: pickAvatarColor(input.username),
        preferences: { create: {} },
      },
    });
    return this.startSession(user, randomUUID(), userAgent);
  }

  async login(input: LoginRequest, userAgent?: string): Promise<Session> {
    const user = await this.db.user.findFirst({
      where: { OR: [{ username: input.identifier }, { email: input.identifier }] },
    });
    // Unknown users and Clerk-only accounts (no SyncLab password) get the same answer and timing.
    if (!user?.passwordHash) {
      await verifyAgainstDummy(input.password);
      throw unauthorized(INVALID_CREDENTIALS, 'invalid_credentials');
    }
    const now = this.now();
    if (user.lockedUntil && user.lockedUntil > now) {
      const retryAfterSec = (user.lockedUntil.getTime() - now.getTime()) / 1000;
      const minutes = Math.ceil(retryAfterSec / 60);
      throw tooManyRequests(
        `Too many failed sign-in attempts. Try again in ${minutes} minute${minutes === 1 ? '' : 's'}.`,
        retryAfterSec,
        'account_locked',
      );
    }
    if (!(await verifyPassword(user.passwordHash, input.password))) {
      // Increment under the database row lock so simultaneous guesses cannot overwrite one
      // another's failure count and bypass the account lockout threshold.
      await this.db.$transaction(async (tx) => {
        const updated = await tx.user.update({
          where: { id: user.id },
          data: { failedLogins: { increment: 1 } },
          select: { failedLogins: true },
        });
        if (updated.failedLogins >= this.config.limits.loginMaxFailures) {
          await tx.user.update({
            where: { id: user.id },
            data: {
              failedLogins: 0,
              lockedUntil: new Date(now.getTime() + this.config.limits.loginLockoutSec * 1000),
            },
          });
        }
      });
      throw unauthorized(INVALID_CREDENTIALS, 'invalid_credentials');
    }
    if (user.failedLogins > 0 || user.lockedUntil) {
      await this.db.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: null },
      });
    }
    return this.startSession(user, randomUUID(), userAgent);
  }

  /** Rotate a refresh token. Reusing an already-rotated token revokes its whole family. */
  async refresh(rawToken: string, userAgent?: string): Promise<Session> {
    const record = await this.db.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
      include: { user: true },
    });
    const now = this.now();
    if (!record || record.revokedAt || record.expiresAt <= now) {
      throw unauthorized('Your session has ended. Sign in again.', 'session_expired');
    }
    if (record.rotatedAt) {
      const withinGrace = now.getTime() - record.rotatedAt.getTime() < REFRESH_REUSE_GRACE_MS;
      if (!withinGrace) {
        await this.revokeFamily(record.familyId);
        throw unauthorized('Your session has ended. Sign in again.', 'session_expired');
      }
    } else {
      const claimed = await this.db.refreshToken.updateMany({
        where: { id: record.id, rotatedAt: null },
        data: { rotatedAt: now },
      });
      if (claimed.count === 0 && !(await this.isWithinGrace(record.id, now))) {
        await this.revokeFamily(record.familyId);
        throw unauthorized('Your session has ended. Sign in again.', 'session_expired');
      }
    }
    return this.startSession(record.user, record.familyId, userAgent);
  }

  async logout(rawToken: string): Promise<void> {
    const record = await this.db.refreshToken.findUnique({
      where: { tokenHash: sha256Hex(rawToken) },
    });
    if (record) await this.revokeFamily(record.familyId);
  }

  async revokeAllForUser(userId: string, exceptFamilyId?: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: {
        userId,
        revokedAt: null,
        ...(exceptFamilyId ? { NOT: { familyId: exceptFamilyId } } : {}),
      },
      data: { revokedAt: this.now() },
    });
  }

  private async isWithinGrace(id: string, now: Date): Promise<boolean> {
    const fresh = await this.db.refreshToken.findUnique({
      where: { id },
      select: { rotatedAt: true },
    });
    return !!fresh?.rotatedAt && now.getTime() - fresh.rotatedAt.getTime() < REFRESH_REUSE_GRACE_MS;
  }

  private async revokeFamily(familyId: string): Promise<void> {
    await this.db.refreshToken.updateMany({
      where: { familyId, revokedAt: null },
      data: { revokedAt: this.now() },
    });
  }

  private async startSession(user: User, familyId: string, userAgent?: string): Promise<Session> {
    const refreshToken = randomToken();
    const refreshExpiresAt = new Date(
      this.now().getTime() + this.config.refreshTokenTtlDays * 86_400_000,
    );
    await this.db.refreshToken.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: sha256Hex(refreshToken),
        expiresAt: refreshExpiresAt,
        userAgent: userAgent?.slice(0, 256) ?? null,
      },
    });
    return {
      user: toMe(user),
      accessToken: await this.tokens.sign(user.id),
      refreshToken,
      refreshExpiresAt,
    };
  }
}
