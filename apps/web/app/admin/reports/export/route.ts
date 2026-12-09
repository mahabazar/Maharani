import { cookies, headers } from 'next/headers';
import { apiFetch } from '../../../../lib/api-runtime';

export const dynamic = 'force-dynamic';

interface Reports {
  days: number;
  summary: { orders: number; revenue: number; average_order: number; cancelled: number };
  daily: { day: string; orders: number; revenue: number }[];
  topProducts: { name: string; sku: string; units: number; revenue: number }[];
  topCustomers: { contact_name: string | null; business_name: string | null; phone: string | null; email: string; orders: number; spent: number }[];
  inventory: { name: string; sku: string; available_quantity: number | null; low_stock_threshold: number | null; sold_units: number }[];
  statusBreakdown: { status: string; count: number }[];
}

function cell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/u.test(text) ? `'${text}` : text;
  return /[",\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}
const rupees = (paise: number) => (paise / 100).toFixed(2);

export async function GET(request: Request) {
  const days = new URL(request.url).searchParams.get('days') ?? '30';
  const cookie = (await cookies()).toString();
  const headerList = await headers();
  const origin = headerList.get('origin') ?? `https://${headerList.get('host') ?? ''}`;
  const response = await apiFetch(`/api/admin/reports?days=${encodeURIComponent(days)}`, {
    headers: { cookie, origin },
    cache: 'no-store',
  });
  if (!response.ok) return new Response('Could not build the report.', { status: response.status });
  const data = await response.json() as Reports;

  const lines: string[] = [];
  lines.push('Maharani Mart — sales report');
  lines.push(`Period (days),${data.days}`);
  lines.push('');
  lines.push('Summary');
  lines.push('Orders,Revenue (INR),Average order (INR),Cancelled');
  lines.push([data.summary.orders, rupees(data.summary.revenue), rupees(Math.round(data.summary.average_order)), data.summary.cancelled].join(','));
  lines.push('');
  lines.push('Orders by status');
  lines.push('Status,Count');
  for (const row of data.statusBreakdown) lines.push([cell(row.status), row.count].join(','));
  lines.push('');
  lines.push('Daily');
  lines.push('Date,Orders,Revenue (INR)');
  for (const row of data.daily) lines.push([cell(row.day), row.orders, rupees(row.revenue)].join(','));
  lines.push('');
  lines.push('Top products');
  lines.push('Product,SKU,Units,Revenue (INR)');
  for (const row of data.topProducts) lines.push([cell(row.name), cell(row.sku), row.units, rupees(row.revenue)].join(','));
  lines.push('');
  lines.push('Top customers');
  lines.push('Contact,Business,Phone,Email,Orders,Spent (INR)');
  for (const row of data.topCustomers) lines.push([cell(row.contact_name), cell(row.business_name), cell(row.phone), cell(row.email), row.orders, rupees(row.spent)].join(','));
  lines.push('');
  lines.push('Inventory');
  lines.push('Product,SKU,Sold units,Available,Threshold');
  for (const row of data.inventory) lines.push([cell(row.name), cell(row.sku), row.sold_units, row.available_quantity ?? 0, row.low_stock_threshold ?? 0].join(','));

  return new Response(`${lines.join('\n')}\n`, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="maharani-report-${data.days}d-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
