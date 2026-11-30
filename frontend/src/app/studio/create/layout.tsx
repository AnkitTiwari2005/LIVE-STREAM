import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Go Live — Broadcast Setup',
  description: 'Configure and launch a live devotional broadcast or private sankalp session on Param Darshan.',
  canonicalPath: '/studio/create/',
  noindex: true,
});

export default function StudioCreateLayout({ children }: { children: React.ReactNode }) {
  return children;
}
