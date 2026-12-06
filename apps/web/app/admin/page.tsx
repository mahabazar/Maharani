import AdminSignOut from './sign-out';

const sections = ['Overview', 'Products', 'Categories', 'Brands', 'Orders', 'Customers', 'Inventory', 'Delivery areas', 'Settings'];

export default function AdminFoundationPage() {
  return <main className="admin-shell"><header className="admin-top"><a href="/" style={{ display: 'flex', alignItems: 'center', gap: 10 }}><span className="brand-mark">M</span><span className="brand-name">Maharani Mart<span className="brand-sub">Administration</span></span></a><AdminSignOut /></header><div className="admin-layout"><p className="eyebrow" style={{ color: 'var(--orange-dark)' }}>Management workspace</p><h1 style={{ font: '500 34px Georgia,serif', margin: '8px 0' }}>Admin foundation</h1><p style={{ color: 'var(--muted)' }}>Secure operational tools will be built here in the admin phase.</p><nav className="admin-nav" aria-label="Admin areas">{sections.map((section) => <span key={section} style={{ padding: '10px 14px', background: 'white', border: '1px solid var(--line)', borderRadius: 8, fontSize: 13, color: 'var(--muted)' }}>{section}</span>)}</nav><div className="admin-notice"><strong>Phase 2 state:</strong> this route is protected by a server-side session and admin-role check. Operational management screens are scheduled for a later phase; no business data is preloaded.</div></div></main>;
}
