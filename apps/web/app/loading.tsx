export default function Loading() {
  return (
    <div className="container-page" style={{ paddingTop: 24 }} aria-busy="true" aria-live="polite">
      <div className="skeleton" style={{ height: 22, width: 220, marginBottom: 16 }} />
      <div className="skeleton" style={{ height: 200, borderRadius: 20, marginBottom: 22 }} />
      <div className="product-grid">
        {Array.from({ length: 10 }, (_, index) => (
          <div key={index} className="skeleton-card">
            <div className="skeleton skeleton-media" />
            <div style={{ paddingBottom: 14 }}>
              <div className="skeleton skeleton-line" style={{ width: '45%' }} />
              <div className="skeleton skeleton-line" style={{ width: '85%' }} />
              <div className="skeleton skeleton-line" style={{ width: '60%' }} />
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only">Loading Maharani Mart</span>
    </div>
  );
}
