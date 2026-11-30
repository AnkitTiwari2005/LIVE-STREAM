import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Contact & Devotee Support',
  description:
    'Contact the Param Darshan support team for assistance with live darshan streaming, Sacred Coins, temple onboarding, or technical queries.',
  canonicalPath: '/contact/',
});

export default function ContactLayout({ children }: { children: React.ReactNode }) {
  return children;
}
