import { USERNAME_PATTERN } from '@synclab/shared';
import { describe, expect, it } from 'vitest';
import { baseUsername, type ClerkProfile } from './clerk.js';

const p = (over: Partial<ClerkProfile>): ClerkProfile => ({
  id: 'user_1',
  email: null,
  emailVerified: false,
  username: null,
  firstName: null,
  lastName: null,
  ...over,
});

/**
 * baseUsername promises a handle that satisfies the username rules. Collisions append "-2", "-3"…,
 * which keeps a valid base valid, so the base itself must already match USERNAME_PATTERN.
 */
describe('baseUsername edge cases', () => {
  it('prefers the Clerk username over the email', () => {
    expect(baseUsername(p({ username: 'Grace_H', email: 'other@uni.test' }))).toBe('grace_h');
  });

  it('trims separators at both ends and collapses runs of other characters', () => {
    expect(baseUsername(p({ username: '__--Ada..Lovelace--__' }))).toBe('ada-lovelace');
    expect(baseUsername(p({ username: 'a  b' }))).toBe('a-b');
  });

  it('falls back to "member" when nothing usable is left', () => {
    expect(baseUsername(p({ username: '!!!' }))).toBe('member');
    expect(baseUsername(p({ username: 'éè' }))).toBe('member');
    expect(baseUsername(p({ email: '...@uni.test' }))).toBe('member');
  });

  it('pads one- and two-character handles to the minimum length', () => {
    expect(baseUsername(p({ username: 'ab' }))).toBe('member-ab');
    expect(baseUsername(p({ email: 'z@uni.test' }))).toBe('member-z');
  });

  it('caps long handles at 24 characters', () => {
    const out = baseUsername(p({ username: 'a'.repeat(40) }));
    expect(out).toBe('a'.repeat(24));
  });

  it.each([
    ['plain', 'Ada.Lovelace!'],
    ['email only', null],
    ['very short', 'x'],
    ['separator lands on the 24-character cut', `${'a'.repeat(23)}.bcd`],
    ['underscore lands on the 24-character cut', `${'b'.repeat(23)}_cd`],
    ['long email local part with dots', null, `${'c'.repeat(23)}.dee@uni.test`],
  ])('always returns a valid username (%s)', (_label, username, email = 'J.Doe+tag@uni.edu') => {
    const out = baseUsername(p({ username, email }));
    expect(out).toMatch(USERNAME_PATTERN);
    // Collision suffixes must keep it valid too.
    expect(`${out.slice(0, 28)}-2`).toMatch(USERNAME_PATTERN);
  });
});
