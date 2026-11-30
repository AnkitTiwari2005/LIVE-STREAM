import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import StreamPlayerClient from './StreamPlayerClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Live Darshan Stream',
  description: 'Watch real-time sacred darshan, chant together, and offer dakshina on Param Darshan.',
  canonicalPath: '/stream/demo/',
  noindex: true,
});

export async function generateStaticParams() {
  return [{ id: 'demo' }];
}

export default function StreamPlayerPage() {
  return <StreamPlayerClient />;
}
