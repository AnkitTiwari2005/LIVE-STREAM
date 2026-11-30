import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Free Kundli Online - Janam Kundali, Dasha & Avakhada',
  description:
    'Generate your Vedic janam kundli online with lagna, moon sign, nakshatra, Vimshottari dasha, and D1/D9 charts, then consult verified pandits.',
  socialTitle: 'Free Kundli Online - Janam Kundali, Dasha & Avakhada | Param Darshan',
  socialDescription:
    'Your Vedic birth chart with lagna, rashi, nakshatra, dasha and avakhada, calculated for your exact birth time and place.',
  canonicalPath: '/kundli/',
});

export default function KundliLayout({ children }: { children: React.ReactNode }) {
  return children;
}
