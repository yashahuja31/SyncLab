import type {
  InvitePreview,
  Language,
  Member,
  Role,
  RoomDetail,
  RoomSummary,
} from '@synclab/shared';
import { hasRole } from '@synclab/shared';
import type { Config } from '../../config.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { ControlBus } from '../../lib/control-bus.js';
import type { Db } from '../../lib/db.js';
import { badRequest, conflict, forbidden, notFound } from '../../lib/errors.js';
import { newInviteCode } from '../auth/tokens.js';
import { createInitialDocState } from '../sync/doc-state.js';

const AVATAR_STACK_SIZE = 5;

const publicUserSelect = {
  id: true,
  username: true,
  displayName: true,
  avatarColor: true,
} as const;

const summaryInclude = {
  owner: { select: publicUserSelect },
  members: {
    orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
    take: AVATAR_STACK_SIZE,
    include: { user: { select: publicUserSelect } },
  },
  _count: { select: { members: true } },
} satisfies Prisma.RoomInclude;

type RoomWithSummary = Prisma.RoomGetPayload<{ include: typeof summaryInclude }>;

function toSummary(room: RoomWithSummary, role: Role): RoomSummary {
  return {
    id: room.id,
    name: room.name,
    role,
    owner: room.owner,
    memberCount: room._count.members,
    members: room.members.map((m) => m.user),
    createdAt: room.createdAt.toISOString(),
    lastActivityAt: room.lastActivityAt.toISOString(),
  };
}

export type Membership = { roomId: string; userId: string; role: Role };

export class RoomsService {
  constructor(
    private readonly db: Db,
    private readonly config: Config,
    private readonly bus: ControlBus,
  ) {}

  /**
   * Resolve the caller's membership. 404 if the room does not exist, 403 if the caller is not a
   * member or lacks the required role.
   */
  async requireRole(
    roomId: string,
    userId: string,
    required: Role = 'viewer',
  ): Promise<Membership> {
    const room = await this.db.room.findUnique({
      where: { id: roomId },
      select: { members: { where: { userId }, select: { role: true } } },
    });
    if (!room) throw notFound('This room does not exist or was deleted.', 'room_not_found');
    const role = room.members[0]?.role;
    if (!role) throw forbidden('You are not a member of this room.', 'not_a_member');
    if (!hasRole(role, required)) {
      throw forbidden(
        required === 'owner'
          ? 'Only the room owner can do that.'
          : 'Viewers can look but not change anything. Ask the owner for edit access.',
        'insufficient_role',
      );
    }
    return { roomId, userId, role };
  }

  async list(userId: string): Promise<RoomSummary[]> {
    const memberships = await this.db.roomMember.findMany({
      where: { userId },
      include: { room: { include: summaryInclude } },
      orderBy: { room: { lastActivityAt: 'desc' } },
    });
    return memberships.map((m) => toSummary(m.room, m.role));
  }

  async create(userId: string, input: { name: string; language: Language }): Promise<RoomDetail> {
    const owned = await this.db.room.count({ where: { ownerId: userId } });
    if (owned >= this.config.limits.maxRoomsPerUser) {
      throw conflict(
        `You can own up to ${this.config.limits.maxRoomsPerUser} rooms. Delete one to create another.`,
        'room_limit_reached',
      );
    }
    const room = await this.db.room.create({
      data: {
        name: input.name,
        ownerId: userId,
        inviteCode: newInviteCode(),
        members: { create: { userId, role: 'owner' } },
        snapshot: { create: { state: createInitialDocState(input.language) } },
      },
      include: summaryInclude,
    });
    return { ...toSummary(room, 'owner'), inviteCode: room.inviteCode };
  }

  async get(roomId: string, userId: string): Promise<RoomDetail> {
    const { role } = await this.requireRole(roomId, userId);
    const room = await this.db.room.findUniqueOrThrow({
      where: { id: roomId },
      include: summaryInclude,
    });
    return { ...toSummary(room, role), inviteCode: role === 'owner' ? room.inviteCode : null };
  }

  async rename(roomId: string, userId: string, name: string): Promise<RoomDetail> {
    await this.requireRole(roomId, userId, 'owner');
    await this.db.room.update({
      where: { id: roomId },
      data: { name, lastActivityAt: new Date() },
    });
    await this.bus.publish({ type: 'room-renamed', roomId, name });
    return this.get(roomId, userId);
  }

  async delete(roomId: string, userId: string): Promise<void> {
    await this.requireRole(roomId, userId, 'owner');
    await this.db.room.delete({ where: { id: roomId } });
    await this.bus.publish({ type: 'room-deleted', roomId });
  }

  async previewInvite(code: string, userId: string): Promise<InvitePreview> {
    const room = await this.db.room.findUnique({
      where: { inviteCode: code },
      include: {
        owner: { select: publicUserSelect },
        members: { where: { userId }, select: { role: true } },
        _count: { select: { members: true } },
      },
    });
    if (!room)
      throw notFound(
        'This invite link is invalid or was revoked. Ask the owner for a new one.',
        'invite_invalid',
      );
    return {
      roomId: room.id,
      name: room.name,
      owner: room.owner,
      memberCount: room._count.members,
      alreadyMember: room.members.length > 0,
    };
  }

  async join(roomId: string, userId: string, inviteCode: string): Promise<RoomDetail> {
    const room = await this.db.room.findUnique({
      where: { id: roomId },
      select: {
        inviteCode: true,
        members: { where: { userId }, select: { role: true } },
        _count: { select: { members: true } },
      },
    });
    if (room?.inviteCode !== inviteCode) {
      throw notFound(
        'This invite link is invalid or was revoked. Ask the owner for a new one.',
        'invite_invalid',
      );
    }
    if (room.members.length > 0) return this.get(roomId, userId);
    if (room._count.members >= this.config.limits.maxMembersPerRoom) {
      throw conflict(
        `This room is full (${this.config.limits.maxMembersPerRoom} members). Ask the owner to make space.`,
        'room_full',
      );
    }
    await this.db.$transaction([
      this.db.roomMember.create({ data: { roomId, userId, role: this.config.defaultJoinRole } }),
      this.db.room.update({ where: { id: roomId }, data: { lastActivityAt: new Date() } }),
    ]);
    await this.bus.publish({ type: 'member-joined', roomId, userId });
    return this.get(roomId, userId);
  }

  async leave(roomId: string, userId: string): Promise<void> {
    const { role } = await this.requireRole(roomId, userId);
    if (role === 'owner') {
      throw badRequest(
        'Owners cannot leave their own room. Delete it instead.',
        'owner_cannot_leave',
      );
    }
    await this.db.$transaction([
      this.db.assistantConnectionGrant.deleteMany({
        where: {
          roomId,
          OR: [{ memberUserId: userId }, { connection: { is: { ownerId: userId } } }],
        },
      }),
      this.db.roomMember.delete({ where: { roomId_userId: { roomId, userId } } }),
    ]);
    await this.bus.publish({ type: 'member-removed', roomId, userId });
  }

  async listMembers(roomId: string, userId: string): Promise<Member[]> {
    await this.requireRole(roomId, userId);
    const members = await this.db.roomMember.findMany({
      where: { roomId },
      orderBy: [{ role: 'asc' }, { joinedAt: 'asc' }],
      include: { user: { select: publicUserSelect } },
    });
    return members.map((m) => ({
      user: m.user,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    }));
  }

  async updateMember(
    roomId: string,
    actorId: string,
    targetId: string,
    role: 'editor' | 'viewer',
  ): Promise<Member> {
    await this.requireRole(roomId, actorId, 'owner');
    if (targetId === actorId)
      throw badRequest('You cannot change your own role.', 'cannot_change_self');
    const existing = await this.db.roomMember.findUnique({
      where: { roomId_userId: { roomId, userId: targetId } },
    });
    if (!existing) throw notFound('That person is not a member of this room.', 'member_not_found');
    const updated = await this.db.roomMember.update({
      where: { roomId_userId: { roomId, userId: targetId } },
      data: { role },
      include: { user: { select: publicUserSelect } },
    });
    await this.bus.publish({ type: 'member-updated', roomId, userId: targetId, role });
    return { user: updated.user, role: updated.role, joinedAt: updated.joinedAt.toISOString() };
  }

  async removeMember(roomId: string, actorId: string, targetId: string): Promise<void> {
    await this.requireRole(roomId, actorId, 'owner');
    if (targetId === actorId)
      throw badRequest(
        'You cannot remove yourself. Delete the room instead.',
        'cannot_remove_self',
      );
    const removed = await this.db.$transaction(async (tx) => {
      await tx.assistantConnectionGrant.deleteMany({
        where: {
          roomId,
          OR: [{ memberUserId: targetId }, { connection: { is: { ownerId: targetId } } }],
        },
      });
      return tx.roomMember.deleteMany({ where: { roomId, userId: targetId } });
    });
    if (removed.count === 0)
      throw notFound('That person is not a member of this room.', 'member_not_found');
    await this.bus.publish({ type: 'member-removed', roomId, userId: targetId });
  }

  async regenerateInvite(roomId: string, userId: string): Promise<string> {
    await this.requireRole(roomId, userId, 'owner');
    const inviteCode = newInviteCode();
    await this.db.room.update({ where: { id: roomId }, data: { inviteCode } });
    return inviteCode;
  }

  async revokeInvite(roomId: string, userId: string): Promise<void> {
    await this.requireRole(roomId, userId, 'owner');
    await this.db.room.update({ where: { id: roomId }, data: { inviteCode: null } });
  }

  async touch(roomId: string): Promise<void> {
    await this.db.room.updateMany({ where: { id: roomId }, data: { lastActivityAt: new Date() } });
  }
}
