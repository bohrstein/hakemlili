import { testConfig } from '../../vitest.shared';

// Database tests share one scratch Postgres (test/setup.ts starts it and applies every migration).
// Each test runs in a transaction that is rolled back; files run one after another so schema-level tests cannot
// disturb the others.
export default testConfig({
  test: { globalSetup: ['./test/setup.ts'], fileParallelism: false, testTimeout: 20_000, hookTimeout: 60_000 },
});
