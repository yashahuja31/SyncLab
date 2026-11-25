import { describe, expect, it } from 'vitest';
import { ASSIGNABLE_ROLES, canManageRoom, canWrite, hasRole } from './roles.js';
import { passwordProblems } from './password.js';
import { LoginRequestSchema, RegisterRequestSchema, UsernameSchema } from './schemas/auth.js';
import {
  CreateRoomRequestSchema,
  InviteCodeSchema,
  UpdateMemberRequestSchema,
} from './schemas/room.js';
import { ChangePasswordRequestSchema, UpdatePreferencesRequestSchema } from './schemas/user.js';

describe('role rules', () => {
  it('orders owner > editor > viewer', () => {
    expect(hasRole('owner', 'editor')).toBe(true);
    expect(hasRole('editor', 'editor')).toBe(true);
    expect(hasRole('viewer', 'editor')).toBe(false);
    expect(hasRole('editor', 'owner')).toBe(false);
  });

  it('lets editors and owners write, only owners manage', () => {
    expect([canWrite('owner'), canWrite('editor'), canWrite('viewer')]).toEqual([
      true,
      true,
      false,
    ]);
    expect([canManageRoom('owner'), canManageRoom('editor')]).toEqual([true, false]);
  });

  it('never allows assigning ownership through member updates', () => {
    expect(ASSIGNABLE_ROLES).not.toContain('owner');
    expect(UpdateMemberRequestSchema.safeParse({ role: 'owner' }).success).toBe(false);
  });
});

describe('password policy', () => {
  it('accepts long passphrases', () => {
    expect(passwordProblems('purple monkey dishwasher')).toEqual([]);
  });

  it('rejects short, common, repeated and personal passwords', () => {
    expect(passwordProblems('short')).toContain('Use at least 10 characters.');
    expect(passwordProblems('Password123')).toContain('This password is too easy to guess.');
    expect(passwordProblems('aaaaaaaaaaaa')).toContain('This password is too easy to guess.');
    expect(passwordProblems('my-name-is-grace!', { username: 'grace' })).toContain(
      'Do not include your username or email in the password.',
    );
    expect(passwordProblems('x'.repeat(129))).toContain('Use at most 128 characters.');
  });
});

describe('auth schemas', () => {
  it('normalises usernames and emails to lowercase', () => {
    const v = RegisterRequestSchema.parse({
      username: '  Grace_H ',
      email: 'Grace@Example.TEST',
      password: 'a-solid-passphrase',
    });
    expect(v).toMatchObject({ username: 'grace_h', email: 'grace@example.test' });
  });

  it('rejects bad usernames', () => {
    for (const bad of ['ab', '-start', 'end-', 'has space', 'x'.repeat(33)]) {
      expect(UsernameSchema.safeParse(bad).success).toBe(false);
    }
  });

  it('reports password problems on the password field', () => {
    const r = RegisterRequestSchema.safeParse({
      username: 'grace',
      email: 'g@example.test',
      password: 'short',
    });
    expect(r.success).toBe(false);
    expect(r.error?.issues[0]?.path).toEqual(['password']);
  });

  it('requires both login fields', () => {
    expect(LoginRequestSchema.safeParse({ identifier: '', password: '' }).success).toBe(false);
  });
});

describe('room and user schemas', () => {
  it('defaults the language and trims names', () => {
    expect(CreateRoomRequestSchema.parse({ name: '  Lab  ' })).toEqual({
      name: 'Lab',
      language: 'python',
    });
    expect(CreateRoomRequestSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(CreateRoomRequestSchema.safeParse({ name: 'x', language: 'cobol' }).success).toBe(false);
  });

  it('validates invite codes', () => {
    expect(InviteCodeSchema.safeParse('abcDEF123_-x').success).toBe(true);
    expect(InviteCodeSchema.safeParse('short').success).toBe(false);
    expect(InviteCodeSchema.safeParse('has spaces here').success).toBe(false);
  });

  it('rejects empty preference updates and reused passwords', () => {
    expect(UpdatePreferencesRequestSchema.safeParse({}).success).toBe(false);
    expect(UpdatePreferencesRequestSchema.safeParse({ editorTabSize: 3 }).success).toBe(false);
    const same = ChangePasswordRequestSchema.safeParse({
      currentPassword: 'old-passphrase-1',
      newPassword: 'old-passphrase-1',
    });
    expect(same.success).toBe(false);
  });
});
