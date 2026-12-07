import { notFound } from 'next/navigation';
import { ProductForm, type ProductFormValues } from '../../../../components/product-form';
import { apiGetSafe } from '../../../../lib/api';
import { ProductImages } from '../../../../components/product-images';

export const dynamic = 'force-dynamic';

interface AdminProductRow {
  id: string; name: string; sku: string; slug: string; description: string; brand_id: string | null;
  category_id: string | null; subcategory_id: string | null; barcode: string | null; unit_label: string;
  pack_size: string; mrp_paise: number; piece_price_paise: number; box_price_paise: number | null;
  box_units: number | null; carton_price_paise: number | null; carton_units: number | null;
  minimum_quantity: number; status: 'draft' | 'active' | 'inactive'; is_featured: number;
  stock_quantity: number; low_stock_threshold: number;
  images: { id: string; objectKey: string; altText: string }[];
}

export default async function EditProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [product, categories, brands, history] = await Promise.all([
    apiGetSafe<AdminProductRow>(`/api/admin/products/${encodeURIComponent(id)}`),
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/categories'),
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/brands'),
    apiGetSafe<{ items: { delta: number; quantity_after: number; reason: string; note: string; created_at: number }[] }>(`/api/admin/products/${encodeURIComponent(id)}/inventory-history`),
  ]);
  if (!product) notFound();

  const initial: ProductFormValues = {
    name: product.name,
    sku: product.sku,
    slug: product.slug,
    description: product.description,
    brandId: product.brand_id ?? '',
    categoryId: product.category_id ?? '',
    subcategoryId: product.subcategory_id ?? '',
    barcode: product.barcode ?? '',
    unitLabel: product.unit_label,
    packSize: product.pack_size,
    mrpPaise: product.mrp_paise,
    piecePricePaise: product.piece_price_paise,
    boxPricePaise: product.box_price_paise,
    boxUnits: product.box_units,
    cartonPricePaise: product.carton_price_paise,
    cartonUnits: product.carton_units,
    minimumQuantity: product.minimum_quantity,
    stockQuantity: product.stock_quantity,
    lowStockThreshold: product.low_stock_threshold,
    status: product.status,
    isFeatured: product.is_featured === 1,
  };

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue / Products</p>
      <h1 className="admin-h1">{product.name}</h1>
      <p className="admin-sub">SKU {product.sku} · {product.stock_quantity} pieces in stock</p>
      <div style={{ display: 'grid', gap: 14 }}>
        <ProductImages
          productId={product.id}
          images={(product.images ?? []).map((image) => ({ id: image.id, objectKey: image.objectKey, altText: image.altText }))}
        />
      </div>
      <ProductForm
        initial={initial}
        productId={product.id}
        categories={(categories?.items ?? []).map((item) => ({ id: item.id, name: item.name }))}
        brands={(brands?.items ?? []).map((item) => ({ id: item.id, name: item.name }))}
        stockHistory={history?.items ?? []}
      />
    </div>
  );
}
