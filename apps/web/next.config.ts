import type { NextConfig } from 'next';

/**
 * Local development proxies /api/* to the Worker over HTTP. In production the
 * request is handled by app/api/[...path]/route.ts, which forwards through the
 * Cloudflare `API` service binding — see lib/api-origin.ts.
 *
 * There is no localhost fallback in a production build: a missing API origin
 * fails the build instead of shipping a bundle that calls a developer machine.
 */
const isProduction = process.env.NODE_ENV === 'production';
const apiOrigin = (process.env.MAHARANI_API_ORIGIN ?? '').trim().replace(/\/+$/u, '');

if (isProduction && apiOrigin && !apiOrigin.startsWith('https://') && !apiOrigin.startsWith('http://127.0.0.1')) {
  throw new Error(`MAHARANI_API_ORIGIN must be an https:// URL in production (got "${apiOrigin}").`);
}

const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { formats: ['image/avif', 'image/webp'] },
  async rewrites() {
    if (isProduction) return [];
    return [{ source: '/api/:path*', destination: `${apiOrigin || 'http://127.0.0.1:8787'}/api/:path*` }];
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
