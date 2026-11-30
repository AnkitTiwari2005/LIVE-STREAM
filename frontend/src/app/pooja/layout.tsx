import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Sacred Poojas & Vedic Rituals Catalog',
  description:
    'Explore live Hindu poojas, Rudrabhishek, Havans, Kathas, and Vedic Astrology rituals performed by KYC-verified Pandits on Param Darshan.',
  canonicalPath: '/pooja/',
});

export default function PoojaLayout({ children }: { children: React.ReactNode }) {
  return children;
}
