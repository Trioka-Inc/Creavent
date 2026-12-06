import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // The event shop is on in tests, as in staging; a test turns it off with vi.stubEnv.
    env: { EVENT_SHOP_ENABLED: 'true' },
    root: './',
    include: ['**/*.e2e-spec.ts'],
  },
});
