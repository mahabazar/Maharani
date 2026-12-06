import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Maharani Mart | Wholesale for your business',
  description: 'A dependable wholesale partner for retailers in Gaya, Bihar.',
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
