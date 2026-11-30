import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Create Account',
  description: 'Create your free Param Darshan devotee account and claim 100 Sacred Coins.',
  canonicalPath: '/register/',
  noindex: true,
});

export default function RegisterLayout({ children }: { children: React.ReactNode }) {
  return children;
}
