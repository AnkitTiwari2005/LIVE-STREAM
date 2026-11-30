import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Verify Email Address',
  description: 'Confirm your email address to activate your Param Darshan account.',
  canonicalPath: '/verify-email/',
  noindex: true,
});

export default function VerifyEmailLayout({ children }: { children: React.ReactNode }) {
  return children;
}
