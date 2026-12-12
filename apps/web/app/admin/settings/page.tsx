import { SettingsForm } from './settings-form';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

export interface AdminSettings {
  business: { name: string; tagline: string; phone: string; email: string; address: string; supportHours: string; gstin: string };
  delivery: { freeAbovePaise: number; defaultFeePaise: number; minimumOrderPaise: number };
  orders: { allowCustomerCancel: boolean; pendingReminder: string };
}

export default async function AdminSettingsPage() {
  const settings = await apiGetSafe<AdminSettings>('/api/admin/settings');
  return <SettingsForm initial={settings} />;
}
