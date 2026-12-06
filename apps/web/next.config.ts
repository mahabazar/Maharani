import type { NextConfig } from 'next';

const apiOrigin = process.env.MAHARANI_API_ORIGIN ?? 'http://127.0.0.1:8787';
const nextConfig: NextConfig = {
  poweredByHeader: false,
  images: { formats: ['image/avif', 'image/webp'] },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiOrigin}/api/:path*` }];
  },
};

export default nextConfig;
