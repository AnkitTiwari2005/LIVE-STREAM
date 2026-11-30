import React from 'react';
import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import { TermsContent } from '@/components/LegalPagesClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Terms of Service',
  description:
    'Terms of Service for Param Darshan live devotional streaming, Vedic pooja bookings, Sacred Coins, and consultations under the Indian IT Act, 2000.',
  canonicalPath: '/terms/',
});

export default function TermsPage() {
  return <TermsContent />;
}
