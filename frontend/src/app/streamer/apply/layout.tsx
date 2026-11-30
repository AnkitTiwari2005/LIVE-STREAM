import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Apply as Verified Pandit',
  description: 'Submit your Vedic credentials and KYC documents to stream on Param Darshan.',
  canonicalPath: '/streamer/apply/',
  noindex: true,
});

export default function StreamerApplyLayout({ children }: { children: React.ReactNode }) {
  return children;
}
