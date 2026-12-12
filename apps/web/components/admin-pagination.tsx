import Link from 'next/link';
import { Icon } from './icon';

/** Server-rendered pagination for admin list tables. */
export function AdminPagination({
  currentPage,
  totalPages,
  base,
  query = {},
}: {
  currentPage: number;
  totalPages: number;
  base: string;
  query?: Record<string, string>;
}) {
  if (totalPages <= 1) return null;
  const build = (page: number) => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) next.set(key, value);
    next.set('page', String(page));
    return `${base}?${next.toString()}`;
  };
  const start = Math.max(1, Math.min(currentPage - 2, totalPages - 6));
  const pages = Array.from({ length: Math.min(7, totalPages) }, (_, index) => start + index).filter((value) => value <= totalPages);

  return (
    <nav aria-label="Pagination" style={{ display: 'flex', gap: 6, justifyContent: 'center', marginTop: 14, flexWrap: 'wrap' }}>
      {currentPage > 1 ? <Link href={build(currentPage - 1)} className="btn btn-sm btn-light"><Icon name="chevron-left" size={13} /> Prev</Link> : null}
      {pages.map((value) => (
        <Link key={value} href={build(value)} className={`btn btn-sm ${value === currentPage ? 'btn-dark' : 'btn-light'}`}>{value}</Link>
      ))}
      {currentPage < totalPages ? <Link href={build(currentPage + 1)} className="btn btn-sm btn-light">Next <Icon name="chevron-right" size={13} /></Link> : null}
    </nav>
  );
}
