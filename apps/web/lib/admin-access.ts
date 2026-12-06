export async function hasAdminSession(cookieHeader: string, fetcher: typeof fetch, apiOrigin: string): Promise<boolean> {
  if (!cookieHeader) return false;
  try {
    const response = await fetcher(`${apiOrigin}/api/auth/me`, { headers: { cookie: cookieHeader }, cache: 'no-store' });
    if (!response.ok) return false;
    const data = await response.json() as { user?: { role?: string } };
    return data.user?.role === 'admin';
  } catch {
    return false;
  }
}
