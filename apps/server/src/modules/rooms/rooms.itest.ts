import type { InvitePreview, Member, RoomDetail, RoomSummary } from '@synclab/shared';
import { STARTER_TEMPLATES } from '@synclab/shared';
import * as Y from 'yjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  createRoom,
  createTestContext,
  joinRoom,
  registerUser,
  type TestContext,
  type TestUser,
} from '../../test/harness.js';

let ctx: TestContext;
let owner: TestUser;
let alice: TestUser;
let bob: TestUser;

beforeEach(async () => {
  ctx = await createTestContext({ MAX_ROOMS_PER_USER: '2', MAX_MEMBERS_PER_ROOM: '3' });
  owner = await registerUser(ctx, 'owner');
  alice = await registerUser(ctx, 'alice');
  bob = await registerUser(ctx, 'bob');
});
afterEach(async () => {
  await closeTestContext(ctx);
});

describe('room lifecycle', () => {
  it('creates a room with an owner membership, invite code and starter document', async () => {
    const room = await createRoom(ctx, owner);
    expect(room).toMatchObject({ name: 'Algorithms lab', role: 'owner', memberCount: 1 });
    expect(room.inviteCode).toMatch(/^[\w-]{12}$/);
    const snapshot = await ctx.db.yjsSnapshot.findUniqueOrThrow({ where: { roomId: room.id } });
    const doc = new Y.Doc();
    Y.applyUpdate(doc, snapshot.state);
    expect(doc.getText('monaco').toJSON()).toBe(STARTER_TEMPLATES.python);
    expect(doc.getMap('meta').get('language')).toBe('python');
    expect(doc.getMap('files').toJSON()).toEqual({
      main: { kind: 'file', name: 'main.py', parentId: null },
    });
  });

  it('lists only rooms I belong to, most recently active first', async () => {
    const a = await createRoom(ctx, owner, 'First');
    const b = await createRoom(ctx, owner, 'Second');
    await joinRoom(ctx, alice, a);
    const mine = await ctx.app.inject({ method: 'GET', url: '/api/rooms', headers: auth(owner) });
    expect(mine.json<RoomSummary[]>().map((r) => r.id)).toEqual([a.id, b.id]);
    const hers = await ctx.app.inject({ method: 'GET', url: '/api/rooms', headers: auth(alice) });
    expect(hers.json<RoomSummary[]>().map((r) => r.name)).toEqual(['First']);
    expect(hers.json<RoomSummary[]>()[0]?.role).toBe('editor');
  });

  it('enforces the per-user room limit', async () => {
    await createRoom(ctx, owner, 'One');
    await createRoom(ctx, owner, 'Two');
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: auth(owner),
      payload: { name: 'Three' },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'room_limit_reached' } });
  });

  it('returns 404 for unknown rooms and 403 for non-members', async () => {
    const room = await createRoom(ctx, owner);
    const missing = await ctx.app.inject({
      method: 'GET',
      url: '/api/rooms/00000000-0000-4000-8000-000000000000',
      headers: auth(owner),
    });
    expect(missing.statusCode).toBe(404);
    const outsider = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}`,
      headers: auth(alice),
    });
    expect(outsider.statusCode).toBe(403);
    expect(outsider.json()).toMatchObject({ error: { code: 'not_a_member' } });
  });

  it('only shows the invite code to the owner', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}`,
      headers: auth(alice),
    });
    expect(res.json<RoomDetail>().inviteCode).toBeNull();
  });

  it('lets only the owner rename and delete, and publishes control events', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    const denied = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}`,
      headers: auth(alice),
      payload: { name: 'Hijacked' },
    });
    expect(denied.statusCode).toBe(403);
    const renamed = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}`,
      headers: auth(owner),
      payload: { name: 'Graph theory' },
    });
    expect(renamed.json<RoomDetail>().name).toBe('Graph theory');
    const del = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/rooms/${room.id}`,
      headers: auth(owner),
    });
    expect(del.statusCode).toBe(204);
    expect(ctx.bus.published).toContainEqual({ type: 'room-deleted', roomId: room.id });
    expect(await ctx.db.yjsSnapshot.count({ where: { roomId: room.id } })).toBe(0);
  });
});

describe('invites and membership', () => {
  it('previews an invite and joins with the default editor role', async () => {
    const room = await createRoom(ctx, owner);
    const preview = await ctx.app.inject({
      method: 'GET',
      url: `/api/invites/${room.inviteCode ?? ''}`,
      headers: auth(alice),
    });
    expect(preview.json<InvitePreview>()).toMatchObject({
      roomId: room.id,
      alreadyMember: false,
      memberCount: 1,
    });
    await joinRoom(ctx, alice, room);
    expect(ctx.bus.published).toContainEqual({
      type: 'member-joined',
      roomId: room.id,
      userId: alice.user.id,
    });
  });

  it('rejects wrong and revoked codes, and regenerated codes invalidate old ones', async () => {
    const room = await createRoom(ctx, owner);
    const wrong = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: auth(alice),
      payload: { inviteCode: 'wrong-code-123' },
    });
    expect(wrong.statusCode).toBe(404);
    const regen = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/invite/regenerate`,
      headers: auth(owner),
    });
    const { inviteCode } = regen.json<{ inviteCode: string }>();
    expect(inviteCode).not.toBe(room.inviteCode);
    const old = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: auth(alice),
      payload: { inviteCode: room.inviteCode },
    });
    expect(old.statusCode).toBe(404);
    await ctx.app.inject({
      method: 'DELETE',
      url: `/api/rooms/${room.id}/invite`,
      headers: auth(owner),
    });
    const revoked = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: auth(alice),
      payload: { inviteCode },
    });
    expect(revoked.statusCode).toBe(404);
  });

  it('enforces the member limit', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    await joinRoom(ctx, bob, room);
    const carol = await registerUser(ctx, 'carol');
    const res = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/join`,
      headers: auth(carol),
      payload: { inviteCode: room.inviteCode },
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ error: { code: 'room_full' } });
  });

  it('lets the owner change roles and remove members, publishing control events', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    const byEditor = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}/members/${owner.user.id}`,
      headers: auth(alice),
      payload: { role: 'viewer' },
    });
    expect(byEditor.statusCode).toBe(403);
    const demote = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}/members/${alice.user.id}`,
      headers: auth(owner),
      payload: { role: 'viewer' },
    });
    expect(demote.json<Member>().role).toBe('viewer');
    expect(ctx.bus.published).toContainEqual({
      type: 'member-updated',
      roomId: room.id,
      userId: alice.user.id,
      role: 'viewer',
    });
    const promoteToOwner = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/rooms/${room.id}/members/${alice.user.id}`,
      headers: auth(owner),
      payload: { role: 'owner' },
    });
    expect(promoteToOwner.statusCode).toBe(400);
    const remove = await ctx.app.inject({
      method: 'DELETE',
      url: `/api/rooms/${room.id}/members/${alice.user.id}`,
      headers: auth(owner),
    });
    expect(remove.statusCode).toBe(204);
    expect(ctx.bus.published).toContainEqual({
      type: 'member-removed',
      roomId: room.id,
      userId: alice.user.id,
    });
    const after = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}`,
      headers: auth(alice),
    });
    expect(after.statusCode).toBe(403);
  });

  it('lets members leave but not the owner', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    const leave = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/leave`,
      headers: auth(alice),
    });
    expect(leave.statusCode).toBe(204);
    const ownerLeave = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${room.id}/leave`,
      headers: auth(owner),
    });
    expect(ownerLeave.statusCode).toBe(400);
  });

  it('lists members with the owner first', async () => {
    const room = await createRoom(ctx, owner);
    await joinRoom(ctx, alice, room);
    const res = await ctx.app.inject({
      method: 'GET',
      url: `/api/rooms/${room.id}/members`,
      headers: auth(alice),
    });
    expect(res.json<Member[]>().map((m) => [m.user.username, m.role])).toEqual([
      ['owner', 'owner'],
      ['alice', 'editor'],
    ]);
  });
});
