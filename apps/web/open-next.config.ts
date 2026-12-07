import { defineCloudflareConfig } from '@opennextjs/cloudflare';

/**
 * OpenNext configuration for the `maharani-web` Worker.
 *
 * Every page is server-rendered (session cookies + live catalogue), so there is
 * no ISR and no incremental cache to configure: the adapter's read-only static
 * assets cache is enough and costs nothing. D1 is deliberately NOT bound here —
 * only the API Worker owns the database.
 *
 * `enableCacheInterception` lets the adapter skip cache reads for routes that
 * read cookies, which is all of them; that is what keeps the Worker from
 * needing a tag/incremental cache backend.
 */
export default defineCloudflareConfig({
  enableCacheInterception: true,
  routePreloadingBehavior: 'none',
});
