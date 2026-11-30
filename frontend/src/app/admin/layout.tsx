import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Admin Operations Console',
  description: 'Param Darshan platform moderation, KYC review, and administrative operations console.',
  canonicalPath: '/admin/',
  noindex: true,
});

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return children;
}
