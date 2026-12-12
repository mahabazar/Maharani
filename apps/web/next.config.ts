import type { NextConfig } from 'next';

/**
 * The API is mounted inside this app at app/api/[...path]/route.ts and runs
 * in-process (see lib/api-runtime.ts), so no rewrite is needed and there is no
 * developer-machine fallback anywhere in the build.
 *
 * MAHARANI_API_ORIGIN is an opt-in escape hatch for running the API on its own
 * port during development. If it is set outside development it must be https,
 * so a production build can never be configured to call http:// or localhost.
 */
const isProduction = process.env.NODE_ENV === 'production';
const apiOrigin = (process.env.MAHARANI_API_ORIGIN ?? '').trim().replace(/\/+$/u, '');

if (isProduction && apiOrigin && !apiOrigin.startsWith('https://')) {
  throw new Error(`MAHARANI_API_ORIGIN must be an https:// URL in production (got "${apiOrigin}").`);
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { formats: ['image/avif', 'image/webp'] },
  async rewrites() {
    // Only used when the API is deliberately run out-of-process in development.
    if (isProduction || !apiOrigin) return [];
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'x-content-type-options', value: 'nosniff' },
          { key: 'x-frame-options', value: 'DENY' },
          { key: 'referrer-policy', value: 'strict-origin-when-cross-origin' },
          { key: 'permissions-policy', value: 'camera=(), microphone=(), geolocation=()' },
          ...(isProduction ? [{ key: 'strict-transport-security', value: 'max-age=31536000; includeSubDomains' }] : []),
        ],
      },
      { source: '/admin/:path*', headers: [{ key: 'x-robots-tag', value: 'noindex, nofollow' }] },
      { source: '/api/:path*', headers: [{ key: 'cache-control', value: 'no-store' }] },
    ];
  },
};

export default nextConfig;
