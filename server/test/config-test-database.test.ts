import { describe, it, expect } from 'vitest';
import { loadConfig } from '../src/platform/config.js';

/**
 * A test run must never reach the development database: booting the app reaps
 * every `running` review there and marks it failed.
 */
const testEnv = (url: string) =>
  ({ NODE_ENV: 'test', DATABASE_URL: url }) as NodeJS.ProcessEnv;

describe('the database a test run may use', () => {
  it('sees the setup file URL, not the one in server/.env', () => {
    // Not imported from `setup/test-database-url.ts`: importing it would set
    // the variable here and hide a missing `setupFiles` entry. Compared as
    // booleans so that a failure never prints a real connection string.
    const url = new URL(process.env.DATABASE_URL ?? 'postgres://unset');
    expect(url.hostname === '127.0.0.1' && url.port === '1').toBe(true);
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    expect(config.databaseUrl === process.env.DATABASE_URL).toBe(true);
  });

  it.each([
    'postgres://devdigest:devdigest@localhost:5432/devdigest',
    'postgres://devdigest:devdigest@127.0.0.1:5433/devdigest',
    'postgres://devdigest:devdigest@[::1]:5432/devdigest',
    'postgres://devdigest:devdigest@localhost/devdigest',
  ])('refuses the development database %s under NODE_ENV=test', (url) => {
    expect(() => loadConfig(testEnv(url))).toThrow(/development database/);
  });

  it('refuses the default URL when a test run sets none', () => {
    expect(() => loadConfig({ NODE_ENV: 'test' } as NodeJS.ProcessEnv)).toThrow(/development database/);
  });

  it('accepts a Testcontainers URL on a random host port', () => {
    const url = 'postgres://devdigest:devdigest@localhost:55012/devdigest';
    expect(loadConfig(testEnv(url)).databaseUrl).toBe(url);
  });

  it('leaves the development server alone', () => {
    const url = 'postgres://devdigest:devdigest@localhost:5433/devdigest';
    const env = { NODE_ENV: 'development', DATABASE_URL: url } as NodeJS.ProcessEnv;
    expect(loadConfig(env).databaseUrl).toBe(url);
  });
});
