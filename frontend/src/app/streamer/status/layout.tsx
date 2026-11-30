import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Broadcaster Verification Status',
  description: 'Track your Param Darshan KYC review and broadcaster approval status.',
  canonicalPath: '/streamer/status/',
  noindex: true,
});

export default function StreamerStatusLayout({ children }: { children: React.ReactNode }) {
  return children;
}
