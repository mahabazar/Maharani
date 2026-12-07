import { Icon } from '../../../components/icon';
import { apiGetSafe } from '../../../lib/api';
import { dateTime } from '../../../lib/format';

export const dynamic = 'force-dynamic';

interface AuditRow {
  action: string; entity_type: string; entity_id: string; metadata_json: string | null; created_at: number; email: string | null;
}

export default async function AdminAuditPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const page = typeof params.page === 'string' ? params.page : '1';
  const data = await apiGetSafe<{ items: AuditRow[]; page: number; pageSize: number }>(`/api/admin/audit?page=${page}&pageSize=50`);
  const rows = data?.items ?? [];

  return (
    <div>
      <p className="text-small text-muted" style={{ margin: 0 }}>Security</p>
      <h1 className="admin-h1">Audit log</h1>
      <p className="admin-sub">Every privileged action — catalogue, orders, inventory, settings and account changes — is recorded here.</p>

      {rows.length === 0 ? (
        <div className="empty-state" style={{ padding: '44px 24px' }}>
          <span className="empty-icon"><Icon name="shield" size={22} /></span>
          <h3>Nothing recorded yet</h3>
          <p>Admin actions will appear here as they happen.</p>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead><tr><th>When</th><th>Actor</th><th>Action</th><th>Entity</th><th>Details</th></tr></thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${row.created_at}-${index}`}>
                  <td style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }}>{dateTime(row.created_at)}</td>
                  <td style={{ fontSize: 12.5 }}>{row.email ?? '—'}</td>
                  <td><code style={{ fontSize: 11.5, background: '#f5f5f4', padding: '2px 6px', borderRadius: 5 }}>{row.action}</code></td>
                  <td style={{ fontSize: 12, color: 'var(--muted)' }}>{row.entity_type}<span style={{ display: 'block', fontSize: 10.5 }}>{row.entity_id.slice(0, 8)}…</span></td>
                  <td style={{ fontSize: 11.5, color: 'var(--muted)', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{row.metadata_json ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'flex', gap: 8, marginTop: 12 }}>
        {page !== '1' ? <a href={`/admin/audit?page=${Math.max(1, Number(page) - 1)}`} className="btn btn-sm btn-light">Previous</a> : null}
        {rows.length === (data?.pageSize ?? 50) ? <a href={`/admin/audit?page=${Number(page) + 1}`} className="btn btn-sm btn-light">Next</a> : null}
      </div>
    </div>
  );
}
