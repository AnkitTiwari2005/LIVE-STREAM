import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Live Pooja & Aarti Schedule',
  description:
    'View upcoming live temple darshans, daily Sandhya Aartis, and scheduled Vedic rituals on Param Darshan.',
  canonicalPath: '/schedule/',
});

export default function ScheduleLayout({ children }: { children: React.ReactNode }) {
  return children;
}
