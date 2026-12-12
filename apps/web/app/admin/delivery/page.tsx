import { PincodeManager } from './pincode-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface PincodeRow { pincode: string; area_name: string; active: number; delivery_fee_paise: number; minimum_order_paise: number; updated_at: number }

export default async function AdminDeliveryPage() {
  const data = await apiGetSafe<{ items: PincodeRow[] }>('/api/admin/pincodes');
  return <PincodeManager initial={data?.items ?? []} />;
}
