import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from './config.js';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  REDIS_URL: 'redis://localhost:6379',
  JWT_SECRET: 'x'.repeat(32),
};

describe('loadConfig', () => {
  it('applies defaults for optional values', () => {
    const c = loadConfig(base);
    expect(c.port).toBe(4000);
    expect(c.accessTokenTtlSec).toBe(900);
    expect(c.limits.maxSourceBytes).toBe(64 * 1024);
    expect(c.corsOrigins).toEqual(['http://localhost:3000']);
  });

  it('parses comma separated origins and booleans', () => {
    const c = loadConfig({
      ...base,
      CORS_ORIGINS: 'https://a.test, https://b.test',
      COOKIE_SECURE: '1',
    });
    expect(c.corsOrigins).toEqual(['https://a.test', 'https://b.test']);
    expect(c.cookieSecure).toBe(true);
  });

  it('gives session refresh its own rate limit, separate from sign-in (D22)', () => {
    const c = loadConfig(base);
    expect(c.limits.refreshRatePerMin).toBe(60);
    expect(c.limits.authRatePerMin).toBe(10);
    const custom = loadConfig({ ...base, REFRESH_RATE_PER_MIN: '240', AUTH_RATE_PER_MIN: '5' });
    expect(custom.limits.refreshRatePerMin).toBe(240);
    expect(custom.limits.authRatePerMin).toBe(5);
    expect(() => loadConfig({ ...base, REFRESH_RATE_PER_MIN: '0' })).toThrow(
      /REFRESH_RATE_PER_MIN/,
    );
  });

  it('lists every invalid variable', () => {
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/DATABASE_URL[\s\S]*JWT_SECRET/);
  });

  it('refuses insecure cookies in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(ConfigError);
  });
});
