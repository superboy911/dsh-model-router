import { defineConfig } from 'vitest/config'

// Out-of-tree plugin: tests resolve `@deepseek-ai/*` packages from this repo's
// own devDependencies (pinned to the harness release the plugin targets), so a
// fresh clone can `pnpm install && pnpm test` without a harness checkout.
export default defineConfig({
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
    // Some suites own process-wide state (session fixtures, HTTP servers);
    // keep them sequential like the vision-toolkit suite does.
    fileParallelism: false,
  },
})
