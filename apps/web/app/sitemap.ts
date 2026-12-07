import type { MetadataRoute } from 'next';
import { apiGetSafe } from '../lib/api';

export const revalidate = 3600;

interface CatalogPage { items: { slug: string }[]; totalPages: number }

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = (process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000').replace(/\/+$/u, '');
  const staticRoutes = ['', '/products', '/categories', '/brands', '/wholesale', '/delivery', '/policies/wholesale', '/policies/delivery', '/policies/returns', '/policies/privacy', '/policies/terms'];

  const entries: MetadataRoute.Sitemap = staticRoutes.map((route) => ({
    url: `${base}${route}`,
    lastModified: new Date(),
    changeFrequency: route === '' ? 'daily' : 'weekly',
    priority: route === '' ? 1 : 0.7,
  }));

  const [categories, brands] = await Promise.all([
    apiGetSafe<{ items: { slug: string }[] }>('/api/categories'),
    apiGetSafe<{ items: { slug: string }[] }>('/api/brands'),
  ]);

  for (const category of categories?.items ?? []) {
    entries.push({ url: `${base}/categories/${category.slug}`, changeFrequency: 'weekly', priority: 0.6 });
  }
  for (const brand of brands?.items ?? []) {
    entries.push({ url: `${base}/brands/${brand.slug}`, changeFrequency: 'weekly', priority: 0.5 });
  }

  // Products are paginated; cap the crawl at a sane number of pages.
  const maxPages = 20;
  for (let page = 1; page <= maxPages; page += 1) {
    const result = await apiGetSafe<CatalogPage & { items: { slug: string }[] }>(`/api/products?page=${page}&pageSize=60`);
    if (!result || result.items.length === 0) break;
    for (const product of result.items) {
      entries.push({ url: `${base}/products/${product.slug}`, changeFrequency: 'weekly', priority: 0.6 });
    }
    if (page >= (result.totalPages ?? 1)) break;
  }

  return entries;
}
