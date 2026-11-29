/**
 * Vitest setup file (`setupFiles` in `vitest.config.ts`): runs in every test
 * worker before the test file is imported, so before `src/platform/config.ts`
 * loads `dotenv/config`. dotenv never overwrites a variable that is already
 * set, so `server/.env` cannot put the development database back.
 *
 * The URL points at port 1 on loopback: a connection is refused at once, so a
 * test that boots the app (the boot reap of stale runs) fails fast and
 * harmlessly instead of writing to a real database. Integration tests are not
 * affected: they pass their Testcontainers handle to `buildApp` as `db`.
 */
const TEST_DATABASE_URL = 'postgres://devdigest:devdigest@127.0.0.1:1/devdigest_no_database_in_tests';

process.env.DATABASE_URL = TEST_DATABASE_URL;
