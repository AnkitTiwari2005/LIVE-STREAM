import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import HomeClient from './HomeClient';

export const metadata: Metadata = buildPageMetadata({
  absoluteTitle: 'Param Darshan - Sacred Live Pooja, Aarti & Vedic Astrology Worldwide',
  description:
    'Join live Hindu poojas, temple aartis, Vedic rituals, and 1-on-1 astrology consultations with verified pandits on Param Darshan. Claim 100 free coins.',
  canonicalPath: '/',
});

export default function HomePage() {
  return <HomeClient />;
}
