import React from 'react';
import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import { RefundContent } from '@/components/LegalPagesClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Refund & Cancellation Policy',
  description:
    'Clear guidelines on Param Darshan Sacred Coins, failed payment auto-reversals, and cancellation terms under the Consumer Protection (E-Commerce) Rules, 2020.',
  canonicalPath: '/refund/',
});

export default function RefundPage() {
  return <RefundContent />;
}
