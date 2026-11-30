import React from 'react';
import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import AboutContent from './AboutContent';

export const metadata: Metadata = buildPageMetadata({
  title: 'About Us - Pt. Rohit Tiwari & Santosh Shastri',
  description:
    'Founded in Delhi by Pt. Rohit Tiwari and Pt. Santosh Kumar Shastri, Param Darshan connects devotees worldwide with live temple darshan and Vedic rituals.',
  canonicalPath: '/about/',
});

export default function AboutPage() {
  return <AboutContent />;
}
