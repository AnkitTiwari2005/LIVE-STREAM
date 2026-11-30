import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import JoinPrivateStreamClient from './JoinPrivateStreamClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Private Sacred Pooja Session',
  description: 'Join an invitation-only live sankalp pooja session on Param Darshan.',
  canonicalPath: '/join/invite/',
  noindex: true,
});

export async function generateStaticParams() {
  return [{ tokenSlug: 'invite' }];
}

export default function JoinPrivateStreamPage() {
  return <JoinPrivateStreamClient />;
}
