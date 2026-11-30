import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import StudioClient from './StudioClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Broadcaster Studio',
  description: 'Live broadcaster studio controls for active Param Darshan devotional sessions.',
  canonicalPath: '/studio/demo/',
  noindex: true,
});

export async function generateStaticParams() {
  return [{ id: 'demo' }];
}

export default function StreamerStudioPage() {
  return <StudioClient />;
}
