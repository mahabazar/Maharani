import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { hasAdminSession } from '../../lib/admin-access';

const apiOrigin = process.env.MAHARANI_API_ORIGIN ?? 'http://127.0.0.1:8787';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const cookieHeader = (await cookies()).toString();
  const authorized = await hasAdminSession(cookieHeader, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(3000) }), apiOrigin);
  if (!authorized) redirect('/login?reason=admin-required');
  return children;
}
