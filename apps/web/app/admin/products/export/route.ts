import { cookies, headers } from 'next/headers';
import { apiFetch } from '../../../../lib/api-runtime';

export const dynamic = 'force-dynamic';

const COLUMNS = [
  'sku', 'name', 'slug', 'description', 'category', 'brand', 'barcode', 'unitLabel', 'packSize',
  'mrpPaise', 'piecePricePaise', 'boxPricePaise', 'boxUnits', 'cartonPricePaise', 'cartonUnits',
  'minimumQuantity', 'stockQuantity', 'lowStockThreshold', 'status', 'isFeatured',
];

function csvCell(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value);
  // Guard against CSV formula injection when the file is opened in a spreadsheet.
  const safe = /^[=+\-@\t\r]/u.test(text) ? `'${text}` : text;
  return /[",\n]/u.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** Browser origin, re-attached for the Worker's same-origin check. */
async function requestOrigin(): Promise<string> {
  const headerList = await headers();
  return headerList.get('origin') ?? `https://${headerList.get('host') ?? ''}`;
}

/** Admin CSV export for the full catalogue (paginated server-side). */
export async function GET() {
  const cookie = (await cookies()).toString();
  const rows: Record<string, unknown>[] = [];
  for (let page = 1; page <= 100; page += 1) {
    const response = await apiFetch(`/api/admin/products?page=${page}&pageSize=60`, {
      headers: { cookie, origin: await requestOrigin() },
      cache: 'no-store',
    });
    if (!response.ok) {
      return new Response('Could not export the catalogue.', { status: response.status });
    }
    const data = await response.json() as {
      items: {
        sku: string; name: string; slug: string; unitLabel: string; packSize: string; mrpPaise: number;
        piecePricePaise: number; boxPricePaise: number | null; boxUnits: number | null;
        cartonPricePaise: number | null; cartonUnits: number | null; minimumQuantity: number;
        stockQuantity: number; lowStock: boolean; isFeatured: boolean;
        brand: { name: string } | null; category: { name: string } | null;
      }[];
      totalPages: number;
    };
    for (const item of data.items) {
      rows.push({
        sku: item.sku,
        name: item.name,
        slug: item.slug,
        description: '',
        category: item.category?.name ?? '',
        brand: item.brand?.name ?? '',
        barcode: '',
        unitLabel: item.unitLabel,
        packSize: item.packSize,
        mrpPaise: item.mrpPaise,
        piecePricePaise: item.piecePricePaise,
        boxPricePaise: item.boxPricePaise ?? '',
        boxUnits: item.boxUnits ?? '',
        cartonPricePaise: item.cartonPricePaise ?? '',
        cartonUnits: item.cartonUnits ?? '',
        minimumQuantity: item.minimumQuantity,
        stockQuantity: item.stockQuantity,
        lowStockThreshold: 10,
        status: 'active',
        isFeatured: item.isFeatured ? 'yes' : 'no',
      });
    }
    if (page >= (data.totalPages ?? 1)) break;
  }

  const csv = [COLUMNS.join(','), ...rows.map((row) => COLUMNS.map((column) => csvCell(row[column])).join(','))].join('\n');
  return new Response(csv, {
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="maharani-products-${new Date().toISOString().slice(0, 10)}.csv"`,
      'cache-control': 'no-store',
    },
  });
}
