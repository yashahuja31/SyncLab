import type { Me, WsTicketResponse } from '@synclab/shared';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  auth,
  closeTestContext,
  createTestContext,
  registerUser,
  type TestContext,
} from '../../test/harness.js';
import { baseUsername, type ClerkGateway, type ClerkProfile } from './clerk.js';
import { InvalidTokenError } from './tokens.js';

/**
 * Fake Clerk: tokens look like "clerk:<userId>" ("clerk-expired:..." is expired). They are not
 * HS256 JWTs, so the resolver routes them to Clerk exactly like real RS256 session tokens.
 */
class FakeClerk implements ClerkGateway {
  readonly profiles = new Map<string, ClerkProfile>();
  readonly getUserCalls: string[] = [];
  readonly deleted: string[] = [];

  add(p: Partial<ClerkProfile> & { id: string }): void {
    this.profiles.set(p.id, {
      email: null,
      emailVerified: false,
      username: null,
      firstName: null,
      lastName: null,
      ...p,
    });
  }

  verify(token: string): Promise<string> {
    if (token.startsWith('clerk-expired:')) return Promise.reject(new InvalidTokenError('expired'));
    const id = token.startsWith('clerk:') ? token.slice(6) : '';
    return this.profiles.has(id)
      ? Promise.resolve(id)
      : Promise.reject(new InvalidTokenError('invalid'));
  }

  getUser(id: string): Promise<ClerkProfile> {
    this.getUserCalls.push(id);
    const p = this.profiles.get(id);
    return p ? Promise.resolve(p) : Promise.reject(new Error('not found'));
  }

  deleteUser(id: string): Promise<void> {
    this.deleted.push(id);
    return Promise.resolve();
  }
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });

let ctx: TestContext;
let clerk: FakeClerk;

beforeEach(async () => {
  clerk = new FakeClerk();
  ctx = await createTestContext({}, { clerk });
});
afterEach(async () => {
  await closeTestContext(ctx);
});

describe('Clerk sign-in (optional provider)', () => {
  it('creates a local account on the first request and reuses it afterwards', async () => {
    clerk.add({
      id: 'user_2abc',
      email: 'grace@uni.test',
      emailVerified: true,
      username: 'Grace.H',
      firstName: 'Grace',
      lastName: 'Hopper',
    });
    const first = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:user_2abc'),
    });
    expect(first.statusCode).toBe(200);
    expect(first.json<Me>()).toMatchObject({
      username: 'grace-h',
      displayName: 'Grace Hopper',
      email: 'grace@uni.test',
      authProvider: 'clerk',
    });
    const again = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:user_2abc'),
    });
    expect(again.json<Me>().id).toBe(first.json<Me>().id);
    expect(clerk.getUserCalls).toEqual(['user_2abc']);
    const row = await ctx.db.user.findUniqueOrThrow({ where: { clerkId: 'user_2abc' } });
    expect(row.passwordHash).toBeNull();
  });

  it('links an existing local account only through a verified email', async () => {
    const local = await registerUser(ctx, 'linus');
    clerk.add({ id: 'user_link', email: 'linus@example.test', emailVerified: true });
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:user_link'),
    });
    expect(res.json<Me>()).toMatchObject({ id: local.user.id, authProvider: 'clerk' });
  });

  it('never links or reuses an unverified email that belongs to someone else', async () => {
    const local = await registerUser(ctx, 'mallory');
    clerk.add({
      id: 'user_evil',
      email: 'mallory@example.test',
      emailVerified: false,
      username: 'mallory',
    });
    const res = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:user_evil'),
    });
    expect(res.statusCode).toBe(200);
    const me = res.json<Me>();
    expect(me.id).not.toBe(local.user.id);
    expect(me.username).toBe('mallory-2');
    expect(me.email).toBe('user_evil@clerk.invalid');
  });

  it('rejects invalid tokens and reports expired ones distinctly', async () => {
    const bad = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:nobody'),
    });
    expect(bad.json()).toMatchObject({ error: { code: 'invalid_token' } });
    clerk.add({ id: 'user_exp' });
    const expired = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk-expired:user_exp'),
    });
    expect(expired.json()).toMatchObject({ error: { code: 'token_expired' } });
  });

  it('keeps SyncLab tokens working alongside Clerk', async () => {
    const local = await registerUser(ctx, 'localuser');
    const res = await ctx.app.inject({ method: 'GET', url: '/api/me', headers: auth(local) });
    expect(res.json<Me>()).toMatchObject({ username: 'localuser', authProvider: 'local' });
  });

  it('works for rooms and WebSocket tickets', async () => {
    clerk.add({ id: 'user_rooms', username: 'roomie' });
    const create = await ctx.app.inject({
      method: 'POST',
      url: '/api/rooms',
      headers: bearer('clerk:user_rooms'),
      payload: { name: 'Clerk room', language: 'cpp' },
    });
    expect(create.statusCode).toBe(201);
    const ticket = await ctx.app.inject({
      method: 'POST',
      url: `/api/rooms/${create.json<{ id: string }>().id}/ws-ticket`,
      headers: bearer('clerk:user_rooms'),
    });
    expect(ticket.json<WsTicketResponse>().ticket).toBeTypeOf('string');
  });

  it('refuses password sign-in and password changes for Clerk accounts', async () => {
    clerk.add({
      id: 'user_nopw',
      username: 'nopassword',
      email: 'nopw@uni.test',
      emailVerified: true,
    });
    await ctx.app.inject({ method: 'GET', url: '/api/me', headers: bearer('clerk:user_nopw') });
    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      payload: { identifier: 'nopassword', password: 'any-password-at-all' },
    });
    expect(login.json()).toMatchObject({ error: { code: 'invalid_credentials' } });
    const change = await ctx.app.inject({
      method: 'POST',
      url: '/api/me/password',
      headers: bearer('clerk:user_nopw'),
      payload: { currentPassword: 'whatever-it-was', newPassword: 'a-new-long-passphrase' },
    });
    expect(change.json()).toMatchObject({ error: { code: 'password_managed_externally' } });
  });

  it('deletes a Clerk account without a password and removes the Clerk user too', async () => {
    clerk.add({ id: 'user_bye', username: 'leaving' });
    await ctx.app.inject({ method: 'GET', url: '/api/me', headers: bearer('clerk:user_bye') });
    const del = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: bearer('clerk:user_bye'),
      payload: { ownedRooms: 'delete' },
    });
    expect(del.statusCode).toBe(200);
    expect(clerk.deleted).toEqual(['user_bye']);
    expect(await ctx.db.user.count({ where: { clerkId: 'user_bye' } })).toBe(0);
  });

  it('lets a linked account (reported as authProvider "clerk") delete itself the way Settings does', async () => {
    // A local account linked through a verified email keeps its password hash, but /api/me reports
    // authProvider "clerk", so Settings hides the password field and sends no password (D25:
    // "Account deletion needs no password"). The server must accept that request.
    const local = await registerUser(ctx, 'linked');
    clerk.add({ id: 'user_linked', email: 'linked@example.test', emailVerified: true });
    const me = await ctx.app.inject({
      method: 'GET',
      url: '/api/me',
      headers: bearer('clerk:user_linked'),
    });
    expect(me.json<Me>()).toMatchObject({ id: local.user.id, authProvider: 'clerk' });
    const del = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: bearer('clerk:user_linked'),
      payload: { ownedRooms: 'delete' },
    });
    expect(del.statusCode, `DELETE /api/me answered ${del.body}`).toBe(200);
    expect(await ctx.db.user.count({ where: { id: local.user.id } })).toBe(0);
  });

  it('still requires the password when a linked account deletes itself from a SyncLab session', async () => {
    const local = await registerUser(ctx, 'linkedlocal');
    clerk.add({ id: 'user_ll', email: 'linkedlocal@example.test', emailVerified: true });
    await ctx.app.inject({ method: 'GET', url: '/api/me', headers: bearer('clerk:user_ll') });
    const noPassword = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(local),
      payload: { ownedRooms: 'delete' },
    });
    expect(noPassword.json()).toMatchObject({ error: { code: 'wrong_password' } });
    const withPassword = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(local),
      payload: { ownedRooms: 'delete', password: local.password },
    });
    expect(withPassword.statusCode).toBe(200);
  });

  it('still requires the password to delete a local account', async () => {
    const local = await registerUser(ctx, 'keepme');
    const res = await ctx.app.inject({
      method: 'DELETE',
      url: '/api/me',
      headers: auth(local),
      payload: { ownedRooms: 'delete' },
    });
    expect(res.json()).toMatchObject({ error: { code: 'wrong_password' } });
  });
});

describe('baseUsername', () => {
  const p = (over: Partial<ClerkProfile>): ClerkProfile => ({
    id: 'u',
    email: null,
    emailVerified: false,
    username: null,
    firstName: null,
    lastName: null,
    ...over,
  });

  it('derives a valid handle from the username, email or a fallback', () => {
    expect(baseUsername(p({ username: 'Ada.Lovelace!' }))).toBe('ada-lovelace');
    expect(baseUsername(p({ email: 'J.Doe+tag@uni.edu' }))).toBe('j-doe-tag');
    expect(baseUsername(p({}))).toBe('member');
    expect(baseUsername(p({ username: 'x' }))).toBe('member-x');
  });
});
