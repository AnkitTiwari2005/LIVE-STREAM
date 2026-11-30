import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';

export const metadata: Metadata = buildPageMetadata({
  title: 'Top Up Sacred Coins',
  description: 'Purchase Sacred Coin packs via Razorpay for live darshan and dakshina.',
  canonicalPath: '/wallet/topup/',
  noindex: true,
});

export default function WalletTopupLayout({ children }: { children: React.ReactNode }) {
  return children;
}
