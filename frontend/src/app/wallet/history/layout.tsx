import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Sacred Coin Transaction History',
  description: 'Review your Param Darshan Sacred Coin ledger, recharges, and viewing history.',
  canonicalPath: '/wallet/history/',
  noindex: true,
});

export default function WalletHistoryLayout({ children }: { children: React.ReactNode }) {
  return children;
}
