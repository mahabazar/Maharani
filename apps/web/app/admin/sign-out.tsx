'use client';

import { useRouter } from 'next/navigation';

export default function AdminSignOut() {
  const router = useRouter();
  async function signOut() {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
    router.replace('/login');
    router.refresh();
  }
  return <button onClick={signOut} style={{ border: '1px solid var(--line)', background: 'white', padding: '9px 12px', borderRadius: 8, cursor: 'pointer' }}>Sign out</button>;
}
