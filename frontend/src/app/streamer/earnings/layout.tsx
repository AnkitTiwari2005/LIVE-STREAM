import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Pandit Ji Earnings & Payouts',
  description: 'Review your dakshina receipts, darshan minutes, and Sacred Coin settlement ledger.',
  canonicalPath: '/streamer/earnings/',
  noindex: true,
});

export default function StreamerEarningsLayout({ children }: { children: React.ReactNode }) {
  return children;
}
