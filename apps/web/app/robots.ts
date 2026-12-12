import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  const base = process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000';
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        // Private areas must never be indexed.
        disallow: ['/admin', '/admin/', '/account', '/account/', '/checkout', '/checkout/', '/cart', '/api/', '/login', '/register'],
      },
    ],
    sitemap: `${base}/sitemap.xml`,
  };
}
