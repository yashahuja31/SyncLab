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

  it('lists every invalid variable', () => {
    expect(() => loadConfig({ JWT_SECRET: 'short' })).toThrow(/DATABASE_URL[\s\S]*JWT_SECRET/);
  });

  it('refuses insecure cookies in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(ConfigError);
  });
});
