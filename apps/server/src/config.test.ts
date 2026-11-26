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
    expect(c.limits.maxSourceBytes).toBe(256 * 1024);
    expect(c.limits.maxFilesPerRoom).toBe(500);
    expect(c.corsOrigins).toEqual(['http://localhost:3000']);
  });

  it('serves the API docs outside production, and in production only when asked', () => {
    expect(loadConfig(base).apiDocs).toBe(true);
    const production = { ...base, NODE_ENV: 'production', COOKIE_SECURE: 'true' };
    expect(loadConfig(production).apiDocs).toBe(false);
    expect(loadConfig({ ...production, API_DOCS: 'true' }).apiDocs).toBe(true);
    expect(loadConfig({ ...base, API_DOCS: 'false' }).apiDocs).toBe(false);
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

describe('loadConfig: optional Clerk sign-in (D25)', () => {
  const sk = 'sk_test_abc123';

  it('leaves Clerk off when CLERK_SECRET_KEY is unset or blank', () => {
    expect(loadConfig(base).clerk).toBeNull();
    expect(loadConfig({ ...base, CLERK_SECRET_KEY: '' }).clerk).toBeNull();
    expect(loadConfig({ ...base, CLERK_SECRET_KEY: '   ' }).clerk).toBeNull();
    // A JWT key or authorized parties without the secret key do not enable Clerk.
    expect(
      loadConfig({ ...base, CLERK_JWT_KEY: 'pem', CLERK_AUTHORIZED_PARTIES: 'https://a.test' })
        .clerk,
    ).toBeNull();
  });

  it('requires the secret key to start with sk_', () => {
    expect(() => loadConfig({ ...base, CLERK_SECRET_KEY: 'pk_test_abc' })).toThrow(
      /CLERK_SECRET_KEY: CLERK_SECRET_KEY must start with sk_/,
    );
  });

  it('defaults the authorized parties to the CORS origins and treats blank values as unset', () => {
    const c = loadConfig({
      ...base,
      CLERK_SECRET_KEY: sk,
      CORS_ORIGINS: 'https://app.test,https://www.app.test',
      CLERK_JWT_KEY: '',
      CLERK_AUTHORIZED_PARTIES: ' ',
    });
    expect(c.clerk).toEqual({
      secretKey: sk,
      jwtKey: undefined,
      authorizedParties: ['https://app.test', 'https://www.app.test'],
    });
  });

  it('parses explicit authorized parties as a comma separated list', () => {
    const c = loadConfig({
      ...base,
      CLERK_SECRET_KEY: sk,
      CLERK_AUTHORIZED_PARTIES: 'https://a.test , https://b.test,',
    });
    expect(c.clerk?.authorizedParties).toEqual(['https://a.test', 'https://b.test']);
  });

  it('turns literal "\\n" sequences in CLERK_JWT_KEY into newlines', () => {
    const oneLine = String.raw`-----BEGIN PUBLIC KEY-----\nMIIBIjAN\n-----END PUBLIC KEY-----`;
    const c = loadConfig({ ...base, CLERK_SECRET_KEY: sk, CLERK_JWT_KEY: oneLine });
    expect(c.clerk?.jwtKey).toBe('-----BEGIN PUBLIC KEY-----\nMIIBIjAN\n-----END PUBLIC KEY-----');
    // A key that already has real newlines is kept as is.
    const multi = 'A\nB';
    expect(loadConfig({ ...base, CLERK_SECRET_KEY: sk, CLERK_JWT_KEY: multi }).clerk?.jwtKey).toBe(
      multi,
    );
  });
});
