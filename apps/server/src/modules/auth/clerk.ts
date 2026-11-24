import { createClerkClient, verifyToken } from '@clerk/backend';
import { AVATAR_COLOR_COUNT } from '@synclab/shared';
import type { Db } from '../../lib/db.js';
import { InvalidTokenError } from './tokens.js';

/** The parts of a Clerk user that SyncLab needs to create or link a local account. */
export type ClerkProfile = {
  id: string;
  email: string | null;
  emailVerified: boolean;
  username: string | null;
  firstName: string | null;
  lastName: string | null;
};

/** Clerk operations, behind an interface so tests can substitute a fake. */
export interface ClerkGateway {
  /** Verify a Clerk session token and return the Clerk user id (`sub`). */
  verify(token: string): Promise<string>;
  getUser(clerkUserId: string): Promise<ClerkProfile>;
  deleteUser(clerkUserId: string): Promise<void>;
}

export type ClerkConfig = {
  secretKey: string;
  jwtKey: string | undefined;
  authorizedParties: string[];
};

/** Real gateway using @clerk/backend. Networkless verification when CLERK_JWT_KEY is set. */
export function createClerkGateway(cfg: ClerkConfig): ClerkGateway {
  const client = createClerkClient({ secretKey: cfg.secretKey });
  return {
    verify: async (token) => {
      try {
        const payload = await verifyToken(token, {
          secretKey: cfg.secretKey,
          ...(cfg.jwtKey ? { jwtKey: cfg.jwtKey } : {}),
          ...(cfg.authorizedParties.length > 0 ? { authorizedParties: cfg.authorizedParties } : {}),
        });
        if (typeof payload.sub !== 'string') throw new InvalidTokenError('invalid');
        return payload.sub;
      } catch (err) {
        if (err instanceof InvalidTokenError) throw err;
        const reason = (err as { reason?: unknown }).reason;
        throw new InvalidTokenError(reason === 'token-expired' ? 'expired' : 'invalid');
      }
    },
    getUser: async (id) => {
      const u = await client.users.getUser(id);
      const primary =
        u.emailAddresses.find((e) => e.id === u.primaryEmailAddressId) ?? u.emailAddresses[0];
      return {
        id: u.id,
        email: primary?.emailAddress.toLowerCase() ?? null,
        emailVerified: primary?.verification?.status === 'verified',
        username: u.username,
        firstName: u.firstName,
        lastName: u.lastName,
      };
    },
    deleteUser: async (id) => {
      await client.users.deleteUser(id);
    },
  };
}

/** Lowercase handle that satisfies the username rules (3–32 chars, a-z 0-9 _ -). */
export function baseUsername(profile: ClerkProfile): string {
  const source = profile.username ?? profile.email?.split('@')[0] ?? 'member';
  const cleaned = source
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    // Cut before trimming, so the cut can never leave a separator at either end.
    .slice(0, 24)
    .replace(/^[-_]+|[-_]+$/g, '');
  return cleaned.length >= 3 ? cleaned : `member-${cleaned}`.replace(/-$/, '');
}

/** Stable avatar color from the Clerk id (ids are ASCII, so code units are fine). */
function colorFor(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % AVATAR_COLOR_COUNT;
}

function displayName(profile: ClerkProfile, username: string): string {
  const full = [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim();
  return (full || profile.username || username).slice(0, 64);
}

/**
 * Maps Clerk users onto local SyncLab accounts. The first request from a Clerk user either links an
 * existing account with the same verified email or creates a new one; later requests hit a cache.
 */
export class ClerkAccounts {
  private readonly cache = new Map<string, string>();

  constructor(
    private readonly db: Db,
    readonly gateway: ClerkGateway,
  ) {}

  /** Verify the token and return the local user id. Throws InvalidTokenError when rejected. */
  async resolve(token: string): Promise<string> {
    const clerkId = await this.gateway.verify(token);
    const cached = this.cache.get(clerkId);
    if (cached) return cached;
    const existing = await this.db.user.findUnique({ where: { clerkId }, select: { id: true } });
    const userId = existing?.id ?? (await this.provision(clerkId));
    this.cache.set(clerkId, userId);
    return userId;
  }

  forget(clerkId: string): void {
    this.cache.delete(clerkId);
  }

  private async provision(clerkId: string): Promise<string> {
    const profile = await this.gateway.getUser(clerkId);
    if (profile.email && profile.emailVerified) {
      const byEmail = await this.db.user.findUnique({ where: { email: profile.email } });
      if (byEmail && !byEmail.clerkId) {
        await this.db.user.update({ where: { id: byEmail.id }, data: { clerkId } });
        return byEmail.id;
      }
    }
    // An unverified email that already belongs to another account is never linked or reused.
    const emailFree =
      profile.email !== null &&
      !(await this.db.user.findUnique({ where: { email: profile.email }, select: { id: true } }));
    const base = baseUsername(profile);
    let username = base;
    for (
      let i = 2;
      await this.db.user.findUnique({ where: { username }, select: { id: true } });
      i++
    ) {
      username = `${base.slice(0, 28)}-${String(i)}`;
    }
    const created = await this.db.user.create({
      data: {
        clerkId,
        username,
        email:
          emailFree && profile.email ? profile.email : `${clerkId.toLowerCase()}@clerk.invalid`,
        passwordHash: null,
        displayName: displayName(profile, username),
        avatarColor: colorFor(clerkId),
        preferences: { create: {} },
      },
      select: { id: true },
    });
    return created.id;
  }
}
