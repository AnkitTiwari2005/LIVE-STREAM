import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'My Broadcasts & Sessions',
  description: 'Manage your scheduled, live, and completed Param Darshan devotional broadcasts.',
  canonicalPath: '/studio/streams/',
  noindex: true,
});

export default function StudioStreamsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
