import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Account & Security Settings',
  description: 'Manage your Param Darshan profile, two-factor authentication, and DPDP privacy controls.',
  canonicalPath: '/account/',
  noindex: true,
});

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return children;
}
