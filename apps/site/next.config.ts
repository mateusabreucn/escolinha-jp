import type { NextConfig } from 'next';
import type { RemotePattern } from 'next/dist/shared/lib/image-config';
import { fileURLToPath } from 'node:url';

function parseRemotePattern(rawUrl: string | undefined): RemotePattern | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return {
      protocol: parsed.protocol === 'https:' ? 'https' : 'http',
      hostname: parsed.hostname,
      port: parsed.port || undefined,
      pathname: '/api/public/media/**',
    };
  } catch {
    return null;
  }
}

const apiInternalUrl = (process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:3000').replace(/\/$/, '');

const remotePatterns: RemotePattern[] = [
  parseRemotePattern(apiInternalUrl),
  parseRemotePattern(process.env.NEXT_PUBLIC_API_URL),
  parseRemotePattern(process.env.NEXT_PUBLIC_SITE_URL),
].filter((pattern): pattern is RemotePattern => pattern !== null);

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
    remotePatterns,
    // Allow Next's image optimizer to fetch from the internal API host in local dev and Docker.
    dangerouslyAllowLocalIP: true,
  },
  rewrites() {
    return Promise.resolve([
      {
        source: '/api/public/media/:id',
        destination: `${apiInternalUrl}/api/public/media/:id`,
      },
    ]);
  },
};

export default nextConfig;
