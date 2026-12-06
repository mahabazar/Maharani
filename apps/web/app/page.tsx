const benefits = [
  { icon: '↗', title: 'Wholesale-first buying', detail: 'Piece and carton prices, clearly presented.' },
  { icon: '⌖', title: 'Made for Gaya retailers', detail: 'Delivery eligibility for configured local areas.' },
  { icon: '₹', title: 'Pay on delivery', detail: 'Cash on delivery. No online payment required.' },
];

export default function HomePage() {
  return <>
    <header className="site-header">
      <div className="header-inner">
        <a href="/" aria-label="Maharani Mart home" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span className="brand-mark">M</span><span className="brand-name">Maharani Mart<span className="brand-sub">Wholesale for business</span></span>
        </a>
        <label className="search-wrap"><span className="search-icon" aria-hidden="true">⌕</span><input type="search" aria-label="Search products" placeholder="Search products, brands or categories" /></label>
        <div className="header-actions"><a href="/login"><span className="account-label">Sign in</span> ♙</a><a href="/cart" aria-label="Shopping cart">▱ <span className="account-label">Cart</span></a></div>
      </div>
      <nav className="nav-strip" aria-label="Main navigation"><a href="/">Home</a><a href="/products">All products</a><a href="/brands">Brands</a><a href="/account/orders">My orders</a></nav>
    </header>
    <main className="page-shell">
      <section className="hero"><div className="hero-content"><span className="eyebrow">Your local wholesale partner</span><h1>Stock your shelves with confidence.</h1><p>A simpler way for Gaya retailers to find everyday essentials at wholesale prices.</p><span className="hero-note">Serving configured delivery areas across Gaya, Bihar</span></div></section>
      <div className="section-heading"><div><h2>Shop wholesale</h2><p>Explore products and pricing for your business.</p></div></div>
      <section className="empty-state" aria-label="Catalog is being prepared"><div><div className="empty-icon">⌑</div><strong>Our catalog is being prepared</strong><p>Products and categories will appear here when added by Maharani Mart.</p></div></section>
      <section className="feature-row" aria-label="How Maharani Mart works">{benefits.map((item) => <article className="feature" key={item.title}><div className="feature-symbol" aria-hidden="true">{item.icon}</div><div><b>{item.title}</b><span>{item.detail}</span></div></article>)}</section>
    </main>
    <footer className="site-footer">Maharani Mart · Wholesale for retailers in Gaya, Bihar</footer>
  </>;
}
