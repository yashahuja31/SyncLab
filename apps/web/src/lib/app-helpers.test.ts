import { describe, expect, it } from 'vitest';
import { inviteLink, parseInviteInput } from './invite';
import { safeNext } from './redirect';
import { relativeTime } from './time';

describe('safeNext', () => {
  it('keeps same-origin paths', () => {
    expect(safeNext('/rooms/abc?x=1')).toBe('/rooms/abc?x=1');
    expect(safeNext('/settings')).toBe('/settings');
  });

  it('rejects anything that could leave the origin', () => {
    for (const bad of [
      '//evil.example',
      '/\\evil.example',
      'https://evil.example',
      'javascript:alert(1)',
      '',
      null,
    ]) {
      expect(safeNext(bad)).toBe('/rooms');
    }
    expect(safeNext(null, '/')).toBe('/');
  });
});

describe('invite input', () => {
  it('accepts a bare code or a full link', () => {
    expect(parseInviteInput('Kx9_fQ2mPa7L')).toBe('Kx9_fQ2mPa7L');
    expect(parseInviteInput('  https://synclab.example/join/Kx9_fQ2mPa7L  ')).toBe('Kx9_fQ2mPa7L');
    expect(parseInviteInput('http://localhost:3000/join/Kx9_fQ2mPa7L/?utm=x')).toBe('Kx9_fQ2mPa7L');
  });

  it('rejects input that holds no valid code', () => {
    for (const bad of [
      '',
      '   ',
      'short',
      'https://synclab.example/rooms/abc',
      'has spaces in it',
      'https://x/join/bad!code',
    ]) {
      expect(parseInviteInput(bad)).toBeNull();
    }
  });

  it('builds links on the given origin', () => {
    expect(inviteLink('Kx9_fQ2mPa7L', 'https://synclab.example')).toBe(
      'https://synclab.example/join/Kx9_fQ2mPa7L',
    );
  });
});

describe('relativeTime', () => {
  const now = Date.parse('2026-11-24T12:00:00Z');
  const ago = (ms: number) => new Date(now - ms).toISOString();

  it('describes recent and older moments', () => {
    expect(relativeTime(ago(10_000), now)).toBe('just now');
    expect(relativeTime(ago(5 * 60_000), now)).toBe('5 minutes ago');
    expect(relativeTime(ago(3 * 3_600_000), now)).toBe('3 hours ago');
    expect(relativeTime(ago(26 * 3_600_000), now)).toBe('yesterday');
    expect(relativeTime(ago(14 * 86_400_000), now)).toBe('2 weeks ago');
    expect(relativeTime(ago(400 * 86_400_000), now)).toBe('last year');
  });
});
