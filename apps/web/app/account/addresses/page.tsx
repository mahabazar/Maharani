import { AddressManager } from './address-manager';
import { apiGetSafe } from '../../../lib/api';

export const dynamic = 'force-dynamic';

interface Address {
  id: string; label: string; recipientName: string; phone: string; line1: string; line2: string;
  locality: string; city: string; district: string; state: string; pincode: string; isDefault: boolean;
}

export default async function AddressesPage() {
  const data = await apiGetSafe<{ items: Address[] }>('/api/customer/addresses');
  return <AddressManager initialAddresses={data?.items ?? []} />;
}
