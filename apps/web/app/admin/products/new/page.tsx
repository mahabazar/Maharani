import Link from 'next/link';
import { ProductForm, emptyProduct } from '../../../../components/product-form';
import { apiGetSafe } from '../../../../lib/api';
import { Icon } from '../../../../components/icon';

export const dynamic = 'force-dynamic';

export default async function NewProductPage() {
  const [categories, brands] = await Promise.all([
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/categories'),
    apiGetSafe<{ items: { id: string; name: string; status: string }[] }>('/api/admin/brands'),
  ]);

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Catalogue / Products</p>
      <h1 className="admin-h1">Add product</h1>
      <p className="admin-sub">Products become visible on the storefront as soon as their status is set to Active.</p>

      {!(categories?.items.length) ? (
        <div className="alert alert-info" style={{ marginBottom: 14 }}>
          <Icon name="info" size={16} />
          <span>
            You have no categories yet. <Link href="/admin/categories" style={{ fontWeight: 700, textDecoration: 'underline' }}>Create categories</Link>{' '}
            first so products can be grouped in the storefront.
          </span>
        </div>
      ) : null}

      <ProductForm
        initial={emptyProduct}
        categories={(categories?.items ?? []).filter((item) => item.status === 'active').map((item) => ({ id: item.id, name: item.name }))}
        brands={(brands?.items ?? []).filter((item) => item.status === 'active').map((item) => ({ id: item.id, name: item.name }))}
      />
    </div>
  );
}
