import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // The event shop is on in tests, as in staging; a test turns it off with vi.stubEnv.
    env: { EVENT_SHOP_ENABLED: 'true' },
    root: './',
    include: ['**/*.int-spec.ts'],
    globalSetup: ['./test/integration/global-setup.ts'],
    // All files share one database, so they run one at a time.
    fileParallelism: false,
    hookTimeout: 120_000,
    // Database tests run one file at a time; 5 s (the default) times out on a busy machine, a real hang still fails.
    testTimeout: 30_000,
  },
});
