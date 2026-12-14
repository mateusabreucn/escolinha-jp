import type { NextConfig } from 'next';
import { fileURLToPath } from 'node:url';

const nextConfig: NextConfig = {
  output: 'standalone',
  // Monorepo: trace dependencies from the repository root so the standalone bundle is complete.
  outputFileTracingRoot: fileURLToPath(new URL('../..', import.meta.url)),
  poweredByHeader: false,
  turbopack: {
    resolveAlias: {
      // tsconfig.json maps @escolinha/shared to src/index.ts so lint/typecheck work before build;
      // Turbopack resolves the compiled ESM output produced by `^build`.
      '@escolinha/shared': '../../packages/shared/dist/index.js',
    },
  },
  images: {
    localPatterns: [{ pathname: '/api/public/media/**' }, { pathname: '/brand/**' }],
  },
};

export default nextConfig;
