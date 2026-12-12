import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

interface Policy {
  title: string;
  intro: string;
  sections: { heading: string; body: string }[];
}

const POLICIES: Record<string, Policy> = {
  delivery: {
    title: 'Delivery policy',
    intro: 'Maharani Mart delivers wholesale orders only within the areas of Gaya, Bihar that our team has enabled.',
    sections: [
      { heading: 'Serviceable pincodes', body: 'Delivery availability is decided by an active pincode record maintained by Maharani Mart. An address whose pincode is not active cannot be saved or used at checkout.' },
      { heading: 'Delivery charges', body: 'Any delivery fee for your area is shown before you confirm an order. Some areas have a minimum order value.' },
      { heading: 'Cash on delivery', body: 'Payment is collected in cash by the delivery partner at the time of delivery. No online payment method is offered.' },
      { heading: 'Order confirmation', body: 'Each order is reviewed by our team. We may contact you on the phone number registered on your account to confirm quantities and delivery timing.' },
    ],
  },
  returns: {
    title: 'Returns and cancellation',
    intro: 'We want every wholesale order to arrive correctly. Please check your goods at the time of delivery.',
    sections: [
      { heading: 'Cancellation before confirmation', body: 'A pending order can be cancelled from your account. Once the store has confirmed and packed an order, cancellation must be requested by contacting the store.' },
      { heading: 'Damaged or incorrect goods', body: 'If a delivered item is damaged, leaking or not what you ordered, refuse that item at delivery or contact the store on the same day with your order number. Stock is released back to the store for cancelled orders.' },
      { heading: 'Food safety', body: 'For hygiene and food-safety reasons, sealed consumables that have been accepted and opened cannot be returned unless the product was defective on arrival.' },
      { heading: 'Refunds for COD orders', body: 'Because payment is collected in cash on delivery, any approved adjustment is settled directly with the store.' },
    ],
  },
  privacy: {
    title: 'Privacy policy',
    intro: 'We collect only the information needed to operate a wholesale storefront and deliver your orders.',
    sections: [
      { heading: 'What we collect', body: 'Your name, business name, phone number, email address, delivery addresses and your order history. Passwords are stored only as salted PBKDF2 hashes and are never readable by our team.' },
      { heading: 'How it is used', body: 'To create and secure your account, validate delivery eligibility, process orders, and contact you about an order. We do not sell your data.' },
      { heading: 'Cookies', body: 'A single HttpOnly session cookie keeps you signed in. We do not use advertising or third-party tracking cookies.' },
      { heading: 'Security', body: 'Session tokens are stored as digests, mutations require same-origin requests, all database access uses parameterized queries, and administrative actions are written to an audit log.' },
      { heading: 'Your choices', body: 'You can update your profile and addresses from your account at any time. Contact the store to request account closure.' },
    ],
  },
  terms: {
    title: 'Terms of service',
    intro: 'By using Maharani Mart you agree to these terms for wholesale ordering within Gaya, Bihar.',
    sections: [
      { heading: 'Business use', body: 'Maharani Mart is a business-to-business wholesale platform intended for retailers and businesses, not for personal retail consumption.' },
      { heading: 'Accounts', body: 'You are responsible for keeping your password confidential and for activity under your account. Provide accurate contact information so we can reach you about orders.' },
      { heading: 'Pricing', body: 'Prices and availability are managed live by Maharani Mart. The amount payable is recomputed on our servers at checkout. If a pricing error is detected, the order may be cancelled and you will be informed.' },
      { heading: 'Minimum quantities', body: 'Minimum order quantities and minimum order values per area are enforced by the platform and shown before you confirm.' },
      { heading: 'Acceptable use', body: 'Do not attempt to probe, overload or gain unauthorised access to the platform. Automated scraping of the catalogue is not permitted.' },
    ],
  },
  wholesale: {
    title: 'Wholesale pricing policy',
    intro: 'Our pricing model is designed to be simple and verifiable for shopkeepers buying in volume.',
    sections: [
      { heading: 'Piece, box and carton pricing', body: 'Each product may have a piece price, a box price and a carton (peti) price. The number of pieces inside a box or carton is shown on the product page and used in every calculation.' },
      { heading: 'Offers', body: 'Offers can apply to a single product, a brand, a category or the whole cart. Offers may require a minimum quantity and may apply only to carton purchases. Where several offers could apply to one line, only the best one is used.' },
      { heading: 'Server-side verification', body: 'The prices displayed in the browser are for information. Before an order is created, the platform re-reads prices, stock and offers from the database and recalculates the total.' },
      { heading: 'MRP', body: 'MRP is displayed for comparison only and never used to compute the amount payable.' },
    ],
  },
};

export const dynamic = 'force-static';

export async function generateStaticParams() {
  return Object.keys(POLICIES).map((slug) => ({ slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const policy = POLICIES[slug];
  if (!policy) return { title: 'Policy not found' };
  return { title: policy.title, description: policy.intro.slice(0, 155) };
}

export default async function PolicyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const policy = POLICIES[slug];
  if (!policy) notFound();

  return (
    <div className="container-page" style={{ paddingTop: 24, maxWidth: 820 }}>
      <nav aria-label="Breadcrumb" style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 10 }}>
        <Link href="/">Home</Link> <span aria-hidden="true">/</span> <span>{policy.title}</span>
      </nav>
      <h1 style={{ margin: '0 0 8px', font: '600 clamp(24px,3vw,32px)/1.2 var(--font-display)', color: 'var(--navy)', letterSpacing: '-0.02em' }}>{policy.title}</h1>
      <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--muted)', lineHeight: 1.7 }}>{policy.intro}</p>
      <div style={{ display: 'grid', gap: 12 }}>
        {policy.sections.map((section) => (
          <section key={section.heading} className="card card-pad">
            <h2 style={{ margin: 0, font: '600 15px var(--font-display)', color: 'var(--navy)' }}>{section.heading}</h2>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: '#475569', lineHeight: 1.7 }}>{section.body}</p>
          </section>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 8, marginTop: 18, flexWrap: 'wrap' }}>
        {Object.entries(POLICIES).filter(([key]) => key !== slug).map(([key, value]) => (
          <Link key={key} href={`/policies/${key}`} className="tag tag-grey" style={{ padding: '7px 12px' }}>{value.title}</Link>
        ))}
      </div>
    </div>
  );
}
