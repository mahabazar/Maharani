import { SettingsForm } from './settings-form';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface ProfileResponse {
  user: { id: string; email: string };
  profile: { businessName: string; contactName: string; phone: string } | null;
}

export default async function SettingsPage() {
  const data = await apiGetSafe<ProfileResponse>('/api/customer/profile');
  return <SettingsForm profile={data?.profile ?? null} email={data?.user.email ?? ''} />;
}
