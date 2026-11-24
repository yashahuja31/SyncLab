import type {
  ChangePasswordRequest,
  DeleteAccountRequest,
  Me,
  Preferences,
  UpdatePreferencesRequest,
  UpdateProfileRequest,
} from '@synclab/shared';
import { PreferencesSchema } from '@synclab/shared';
import type { UserPreferences } from '../../generated/prisma/client.js';
import type { ControlBus, ControlEvent } from '../../lib/control-bus.js';
import type { ClerkAccounts } from '../auth/clerk.js';
import type { Db } from '../../lib/db.js';
import { badRequest, unauthorized } from '../../lib/errors.js';
import { toMe, type AuthService } from '../auth/auth.service.js';
import { hashPassword, verifyPassword } from '../auth/password.js';

function toPreferences(p: UserPreferences): Preferences {
  return PreferencesSchema.parse({
    theme: p.theme,
    accent: p.accent,
    editorFontSize: p.editorFontSize,
    editorWordWrap: p.editorWordWrap,
    editorMinimap: p.editorMinimap,
    editorTabSize: p.editorTabSize,
  });
}

export class UsersService {
  constructor(
    private readonly db: Db,
    private readonly auth: AuthService,
    private readonly bus: ControlBus,
    private readonly clerk: ClerkAccounts | null = null,
  ) {}

  async me(userId: string): Promise<Me> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized('Your account no longer exists.', 'account_deleted');
    return toMe(user);
  }

  async updateProfile(userId: string, input: UpdateProfileRequest): Promise<Me> {
    await this.me(userId);
    const user = await this.db.user.update({
      where: { id: userId },
      data: {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.avatarColor !== undefined ? { avatarColor: input.avatarColor } : {}),
      },
    });
    return toMe(user);
  }

  async preferences(userId: string): Promise<Preferences> {
    await this.me(userId);
    const prefs = await this.db.userPreferences.upsert({
      where: { userId },
      update: {},
      create: { userId },
    });
    return toPreferences(prefs);
  }

  async updatePreferences(userId: string, input: UpdatePreferencesRequest): Promise<Preferences> {
    await this.me(userId);
    const prefs = await this.db.userPreferences.upsert({
      where: { userId },
      update: input,
      create: { userId, ...input },
    });
    return toPreferences(prefs);
  }

  /** Changes the password and signs out every other session. */
  async changePassword(userId: string, input: ChangePasswordRequest): Promise<void> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized('Your account no longer exists.', 'account_deleted');
    if (!user.passwordHash) {
      throw badRequest(
        'Your password is managed by your sign-in provider. Change it there.',
        'password_managed_externally',
      );
    }
    if (!(await verifyPassword(user.passwordHash, input.currentPassword))) {
      throw badRequest('Your current password is incorrect.', 'wrong_password', [
        { path: 'currentPassword', message: 'Your current password is incorrect.' },
      ]);
    }
    await this.db.user.update({
      where: { id: userId },
      data: { passwordHash: await hashPassword(input.newPassword) },
    });
    await this.auth.revokeAllForUser(userId);
  }

  /**
   * Delete the account. Owned rooms are either transferred (to the longest-standing editor, or
   * failing that the longest-standing member) or deleted. Rooms with no other members are
   * always deleted.
   */
  async deleteAccount(
    userId: string,
    input: DeleteAccountRequest,
    { viaClerkSession = false }: { viaClerkSession?: boolean } = {},
  ): Promise<{ transferred: number; deleted: number }> {
    const user = await this.db.user.findUnique({ where: { id: userId } });
    if (!user) throw unauthorized('Your account no longer exists.', 'account_deleted');
    // A request made with a Clerk session is confirmed by that session (D25). Any other request on an
    // account that has a SyncLab password must repeat it, including linked accounts signed in locally.
    const confirmedByClerk = viaClerkSession && user.clerkId !== null;
    if (
      !confirmedByClerk &&
      user.passwordHash &&
      !(await verifyPassword(user.passwordHash, input.password ?? ''))
    ) {
      throw badRequest('That password is incorrect.', 'wrong_password', [
        { path: 'password', message: 'That password is incorrect.' },
      ]);
    }

    const events: ControlEvent[] = [];
    let transferred = 0;
    let deleted = 0;

    await this.db.$transaction(async (tx) => {
      const owned = await tx.room.findMany({
        where: { ownerId: userId },
        select: {
          id: true,
          members: {
            where: { userId: { not: userId } },
            orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
            take: 1,
            select: { userId: true },
          },
        },
      });
      for (const room of owned) {
        const heir = room.members[0];
        if (input.ownedRooms === 'transfer' && heir) {
          await tx.room.update({ where: { id: room.id }, data: { ownerId: heir.userId } });
          await tx.roomMember.update({
            where: { roomId_userId: { roomId: room.id, userId: heir.userId } },
            data: { role: 'owner' },
          });
          events.push({
            type: 'member-updated',
            roomId: room.id,
            userId: heir.userId,
            role: 'owner',
          });
          transferred += 1;
        } else {
          await tx.room.delete({ where: { id: room.id } });
          events.push({ type: 'room-deleted', roomId: room.id });
          deleted += 1;
        }
      }
      const memberships = await tx.roomMember.findMany({
        where: { userId },
        select: { roomId: true },
      });
      for (const m of memberships)
        events.push({ type: 'member-removed', roomId: m.roomId, userId });
      await tx.user.delete({ where: { id: userId } });
    });

    for (const e of events) await this.bus.publish(e);
    if (user.clerkId && this.clerk) {
      this.clerk.forget(user.clerkId);
      // Best effort: the local account is already gone; a Clerk failure must not resurrect it.
      await this.clerk.gateway.deleteUser(user.clerkId).catch(() => undefined);
    }
    return { transferred, deleted };
  }
}
