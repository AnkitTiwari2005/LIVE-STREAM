import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Frequently Asked Questions',
  description:
    'Find answers about Param Darshan Sacred Coins, metered live darshan billing, KYC-verified Pandits, and DPDP data privacy.',
  canonicalPath: '/faq/',
});

export default function FaqLayout({ children }: { children: React.ReactNode }) {
  return children;
}
