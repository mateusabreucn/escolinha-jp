import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests read @escolinha/shared from source (as tsconfig.json does), so they don't need it built.
const resolve = {
  alias: {
    '@escolinha/shared': fileURLToPath(
      new URL('../../packages/shared/src/index.ts', import.meta.url),
    ),
  },
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve,
        test: {
          name: 'api-unit',
          include: ['src/**/*.test.ts'],
          exclude: ['src/**/*.int.test.ts'],
        },
      },
      {
        resolve,
        test: {
          name: 'api-integration',
          include: ['src/**/*.int.test.ts'],
          testTimeout: 60_000,
          hookTimeout: 120_000,
        },
      },
    ],
  },
});
