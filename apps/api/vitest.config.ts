import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Resolves the path aliases declared in tsconfig.json, including the ones
  // added by `nest g library`. Requires Vite 8, which ships this option.
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    // The event shop is on in tests, as in staging; a test turns it off with vi.stubEnv.
    env: { EVENT_SHOP_ENABLED: 'true' },
    root: './',
    // e2e specs run here too, so `pnpm test` covers them.
    include: ['**/*.spec.ts', '**/*.e2e-spec.ts'],
  },
});
