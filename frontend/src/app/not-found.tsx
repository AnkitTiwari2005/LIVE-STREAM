import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import NotFoundContent from './NotFoundContent';

export const metadata: Metadata = buildPageMetadata({
  title: 'Page Not Found',
  description: 'The requested Param Darshan page or sacred broadcast could not be found.',
  noindex: true,
});

export default function NotFoundPage() {
  return <NotFoundContent />;
}
