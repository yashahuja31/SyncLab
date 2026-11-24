import type { Me, Preferences, RoomSummary } from '@synclab/shared';
import { DEFAULT_PREFERENCES } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  createRoom,
  createTestContext,
  csrfHeaders,
  joinRoom,
  registerUser,
  type TestContext,
  type TestUser,
} from '../../test/harness.js';

let ctx: TestContext;
let ada: TestUser;

beforeEach(async () => {
  ctx = await createTestContext();
  ada = await registerUser(ctx, 'ada');
});
afterEach(async () => {
  await closeTestContext(ctx);
});

describe('profile and preferences', () => {
  it('reads and updates the profile', async () => {
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: auth(ada),
      payload: { displayName: 'Ada Lovelace', avatarColor: 3 },
    });
    expect(res.json<Me>()).toMatchObject({ displayName: 'Ada Lovelace', avatarColor: 3 });
    const bad = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me',
      headers: auth(ada),
      payload: { avatarColor: 99 },
    });
    expect(bad.statusCode).toBe(400);
  });

  it('returns default preferences and applies partial updates', async () => {
    const initial = await ctx.app.inject({
      method: 'GET',
      url: '/api/me/preferences',
      headers: auth(ada),
    });
    expect(initial.json<Preferences>()).toEqual(DEFAULT_PREFERENCES);
    const res = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: auth(ada),
      payload: { theme: 'dark', accent: 'green', editorFontSize: 16 },
    });
    expect(res.json<Preferences>()).toEqual({
      ...DEFAULT_PREFERENCES,
      theme: 'dark',
      accent: 'green',
      editorFontSize: 16,
    });
    const invalid = await ctx.app.inject({
      method: 'PATCH',
      url: '/api/me/preferences',
      headers: auth(ada),
      payload: { accent: 'neon' },
    });
    expect(invalid.statusCode).toBe(400);
  });
});

describe('password change', () => {
  it('requires the current password and signs out other sessions', async () => {
    const wrong = await ctx.app.inject({
      method: 'POST',
      url: '/api/me/password',
      headers: auth(ada),
      payload: { currentPassword: 'nope-not-it', newPassword: 'a-brand-new-passphrase' },
    });
    expect(wrong.statusCode).toBe(400);
    const ok = await ctx.app.inject({
      method: 'POST',
      url: '/api/me/password',
      headers: auth(ada),
      payload: { currentPassword: ada.password, newPassword: 'a-brand-new-passphrase' },
    });
    expect(ok.statusCode).toBe(204);
    const refresh = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      headers: csrfHeaders(ada.cookies),
    });
    expect(refresh.statusCode).toBe(401);
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'ada', password: 'a-brand-new-passphrase' },
    });
    expect(login.statusCode).toBe(200);
  });
});

describe('account deletion', () => {
  it('transfers owned rooms to the longest-standing editor and deletes empty ones', async () => {
    const shared = await createRoom(ctx, ada, 'Shared');
    const solo = await createRoom(ctx, ada, 'Solo');
    const bob = await registerUser(ctx, 'bob');
    const cy = await registerUser(ctx, 'cyd');
    await joinRoom(ctx, bob, shared);
    await joinRoom(ctx, cy, shared);
    const res = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(ada),
      payload: { password: ada.password, ownedRooms: 'transfer' },
    });
    expect(res.json()).toEqual({ transferred: 1, deleted: 1 });
    const bobsRooms = await ctx.app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: auth(bob),
    });
    expect(bobsRooms.json<RoomSummary[]>()[0]).toMatchObject({ id: shared.id, role: 'owner' });
    expect(await ctx.db.room.count({ where: { id: solo.id } })).toBe(0);
    expect(ctx.bus.published).toContainEqual({ type: 'room-deleted', roomId: solo.id });
    expect(ctx.bus.published).toContainEqual({
      type: 'member-removed',
      roomId: shared.id,
      userId: ada.user.id,
    });
    const me = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: auth(ada) });
    expect(me.statusCode).toBe(401);
  });

  it('deletes owned rooms when asked, and requires the password', async () => {
    const room = await createRoom(ctx, ada);
    const bob = await registerUser(ctx, 'bob');
    await joinRoom(ctx, bob, room);
    const wrong = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(ada),
      payload: { password: 'not-my-password', ownedRooms: 'delete' },
    });
    expect(wrong.statusCode).toBe(400);
    const res = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(ada),
      payload: { password: ada.password, ownedRooms: 'delete' },
    });
    expect(res.json()).toEqual({ transferred: 0, deleted: 1 });
    const bobsRooms = await ctx.app.inject({
      method: 'GET',
      url: '/api/rooms',
      headers: auth(bob),
    });
    expect(bobsRooms.json<RoomSummary[]>()).toEqual([]);
  });
});
