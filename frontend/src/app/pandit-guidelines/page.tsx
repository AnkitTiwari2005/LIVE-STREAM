import React from 'react';
import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import { PanditGuidelinesContent } from '@/components/LegalPagesClient';

export const metadata: Metadata = buildPageMetadata({
  title: 'Vedic Pandit Verification & Code of Ethics',
  description:
    'Stringent accreditation standards, priesthood credential verification, and strict anti-superstition guidelines for streamers on Param Darshan.',
  canonicalPath: '/pandit-guidelines/',
});

export default function PanditGuidelinesPage() {
  return <PanditGuidelinesContent />;
}
