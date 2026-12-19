import path from 'node:path';
import { defineConfig } from 'vitest/config';

const fromRoot = (relative: string) => path.resolve(import.meta.dirname, relative);

export default defineConfig({
  resolve: {
    alias: {
      // Tests run against source, so a unit test never needs a prior build.
      '@raqeem/shared': fromRoot('packages/shared/src/index.ts'),
      '@raqeem/db': fromRoot('packages/db/src/index.ts'),
      '@raqeem/tiktok': fromRoot('packages/tiktok/src/index.ts'),
      '@raqeem/rules': fromRoot('packages/rules/src/index.ts'),
      '@raqeem/reporting': fromRoot('packages/reporting/src/index.ts'),
    },
  },
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          environment: 'node',
          include: ['packages/*/test/**/*.test.ts', 'apps/*/test/**/*.test.ts'],
          exclude: ['**/node_modules/**', '**/*.int.test.ts'],
        },
      },
      {
        test: {
          name: 'integration',
          environment: 'node',
          include: ['**/*.int.test.ts'],
          exclude: ['**/node_modules/**'],
          fileParallelism: false,
          testTimeout: 60_000,
          hookTimeout: 180_000,
        },
      },
    ],
  },
});
