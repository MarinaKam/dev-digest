import { configDefaults, defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  resolve: {
    alias: {
      '@devdigest/shared': path.resolve(__dirname, 'src/vendor/shared'),
      '@devdigest/reviewer-core': path.resolve(__dirname, '../reviewer-core/src'),
    },
  },
  test: {
    globals: true,
    environment: 'node',
    include: ['test/**/*.test.ts', 'src/**/*.test.ts'],
    // Timing guards are not reliable under parallel load: only `pnpm test:perf` runs them.
    exclude: process.env.VITEST_PERF ? configDefaults.exclude : [...configDefaults.exclude, '**/*.perf.test.ts'],
    // Points DATABASE_URL away from the development database before `.env` loads.
    setupFiles: ['test/setup/test-database-url.ts'],
    // Testcontainers integration tests can be slow to spin up Postgres.
    testTimeout: 120_000,
    hookTimeout: 120_000,
  },
});
