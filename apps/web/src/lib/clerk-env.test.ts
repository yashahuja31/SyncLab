import { afterEach, describe, expect, it, vi } from 'vitest';

/** clerk-env reads the key once at import time, so each case imports a fresh copy. */
async function load(key: string | undefined) {
  vi.resetModules();
  if (key === undefined) vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', undefined);
  else vi.stubEnv('VITE_CLERK_PUBLISHABLE_KEY', key);
  return import('./clerk-env');
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('clerk-env', () => {
  it('is disabled without a key, with a blank key or with a non-publishable key', async () => {
    for (const key of [undefined, '', '   ', 'sk_test_secret', 'pk_other_abc', 'test']) {
      const env = await load(key);
      expect(env.clerkEnabled, `key ${JSON.stringify(key)}`).toBe(false);
      expect(env.CLERK_PUBLISHABLE_KEY).toBe('');
    }
  });

  it('is enabled by pk_test_ and pk_live_ keys, trimmed', async () => {
    const test = await load('  pk_test_abc123  ');
    expect(test.clerkEnabled).toBe(true);
    expect(test.CLERK_PUBLISHABLE_KEY).toBe('pk_test_abc123');
    const live = await load('pk_live_xyz');
    expect(live.clerkEnabled).toBe(true);
    expect(live.CLERK_PUBLISHABLE_KEY).toBe('pk_live_xyz');
  });
});
