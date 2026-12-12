/**
 * Server-side admin check used by the /admin layout.
 *
 * It accepts a *path* rather than an absolute URL so the same code works with
 * the local HTTP origin and the production service binding. Failures are closed:
 * any network/parse error means "not an admin".
 */
export type ApiPathFetcher = (path: string, init?: RequestInit) => Promise<Response>;

export async function hasAdminSession(cookieHeader: string, fetcher: ApiPathFetcher): Promise<boolean> {
  if (!cookieHeader) return false;
  try {
    const response = await fetcher('/api/auth/me', {
      headers: { cookie: cookieHeader },
      cache: 'no-store',
      signal: AbortSignal.timeout(4000),
    });
    if (!response.ok) return false;
    const data = await response.json() as { user?: { role?: string } };
    return data.user?.role === 'admin';
  } catch {
    return false;
  }
}
