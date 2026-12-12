import type { Metadata, Viewport } from 'next';
import './globals.css';
import { SiteHeader } from '../components/site-header';
import { SiteFooter, type FooterBusiness } from '../components/site-footer';
import { getCartSummary, getCurrentUser, apiGetSafe } from '../lib/api';

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? 'http://localhost:3000'),
  title: {
    default: 'Maharani Mart — Wholesale for business in Gaya, Bihar',
    template: '%s · Maharani Mart',
  },
  description:
    'Buy FMCG essentials at wholesale prices in Gaya, Bihar. Transparent piece and peti pricing, minimum order quantities, cash on delivery, and delivery only to the areas we serve.',
  keywords: ['wholesale', 'FMCG', 'Gaya', 'Bihar', 'kirana', 'B2B', 'cash on delivery', 'peti price'],
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    siteName: 'Maharani Mart',
    title: 'Maharani Mart — Wholesale for business',
    description: 'Wholesale FMCG storefront for retailers in Gaya, Bihar. Cash on delivery.',
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#ea580c',
};

interface BusinessBlock {
  name: string;
  tagline: string;
  phone: string;
  email: string;
  address: string;
  supportHours: string;
  gstin: string;
}

const fallbackBusiness: FooterBusiness = {
  name: 'Maharani Mart',
  tagline: 'Wholesale for business',
  phone: '',
  email: '',
  address: 'Gaya, Bihar',
  supportHours: '',
  gstin: '',
};

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const [user, cart, business] = await Promise.all([
    getCurrentUser(),
    getCartSummary(),
    apiGetSafe<BusinessBlock>('/api/store/info'),
  ]);

  return (
    <html lang="en-IN">
      <body>
        <a href="#main" className="skip-link">Skip to content</a>
        <SiteHeader
          user={user ? { name: user.profile?.contact_name ?? user.email, email: user.email, role: user.role } : null}
          cartCount={cart.itemCount}
          cartTotal={cart.totalPaise}
          announcement="Wholesale prices for retailers across Gaya, Bihar"
        />
        <main id="main">{children}</main>
        <SiteFooter business={business ? { ...fallbackBusiness, ...business } : fallbackBusiness} />
      </body>
    </html>
  );
}
