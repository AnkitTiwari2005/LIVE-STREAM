import type { Metadata } from 'next';
import { buildPageMetadata } from '@/lib/seo';
import PanditProfileClient from './PanditProfileClient';

const CURATED_PANDIT_METADATA: Record<string, { title: string; description: string }> = {
  'rohit-tiwari': {
    title: 'Pt. Rohit Tiwari — Jyotishacharya (Founder)',
    description:
      'Profile and Vedic astrology consultations by Pandit Rohit Tiwari (Founder), specializing in Matrimonial Advice, Kundli Milan, and Parashari Jyotish.',
  },
  'santosh-shastri': {
    title: 'Pt. Santosh Kumar Shastri — Vastu & Jyotish',
    description:
      'Profile and Vedic consultations by Pandit Santosh Kumar Shastri (Co-Founder), specializing in Vastu Shastra, Kundli Milan, and Vedic rituals.',
  },
  'ravi-pathak': {
    title: 'Pt. Ravi Pathak — Karmakand Specialist',
    description:
      'Profile and authentic rituals by Pandit Ravi Pathak, specializing in Karmakand, Maha Yagya, and Vedic Anushthan.',
  },
  'nitin-sharma': {
    title: 'Pt. Nitin Sharma — Karmakand & Sundarkand',
    description:
      'Profile and devotional recitations by Pandit Nitin Sharma, specializing in Karmakand, Sundarkand Path, and Hanuman Aradhana.',
  },
  'umesh-shastri': {
    title: 'Pt. Umesh Shastri — Rudrabhishek & Devi Pooja',
    description:
      'Profile and sacred ceremonies by Pandit Umesh Shastri, specializing in Rudrabhishek, Devi Pooja, and Durga Saptashati.',
  },
  'kuber-tripathi': {
    title: 'Acharya Kuber Dutt Tripathi — Jyotish Specialist',
    description:
      'Profile and devotional guidance by Acharya Kuber Dutt Tripathi, specializing in Jyotish, Karmakand, and Bhajan Sandhya.',
  },
  'subhash-shastri': {
    title: 'Pt. Subhash Shastri — Rudrabhishek & Vedic Pooja',
    description:
      'Profile and Vedic rituals by Pandit Subhash Shastri, specializing in Satyanarayan Pooja, Durga Saptashati, Navgrah Poojan, and Rudrabhishek.',
  },
  'sumit-shastri': {
    title: 'Pt. Sumit Shastri — Karmakand & Jyotish',
    description:
      'Profile and Vedic rituals by Pandit Sumit Shastri, specializing in Karmakand, Vedic Astrology, Pooja Vidhi, and Kundli Milan.',
  },
  'nandkishor-tripathi': {
    title: 'Pt. Nandkishor Tripathi — Karmakand & Jyotish',
    description:
      'Profile and Vedic rituals by Pandit Nandkishor Tripathi, specializing in Karmakand, Vedic Astrology, Graha Shanti, and Anushthan.',
  },
};

export async function generateMetadata({
  params,
}: {
  params: { id: string };
}): Promise<Metadata> {
  const { id } = await Promise.resolve(params);
  const meta = CURATED_PANDIT_METADATA[id];
  if (meta) {
    return buildPageMetadata({
      title: meta.title,
      description: meta.description,
      canonicalPath: `/pandit/${id}/`,
    });
  }
  return buildPageMetadata({
    title: 'Verified Vedic Pandit Profile',
    description:
      'View verified Vedic Pandit credentials, ritual specialties, and upcoming live poojas on Param Darshan.',
    noindex: true,
  });
}

export async function generateStaticParams() {
  return [
    { id: 'rohit-tiwari' },
    { id: 'santosh-shastri' },
    { id: 'ravi-pathak' },
    { id: 'nitin-sharma' },
    { id: 'umesh-shastri' },
    { id: 'kuber-tripathi' },
    { id: 'subhash-shastri' },
    { id: 'sumit-shastri' },
    { id: 'nandkishor-tripathi' },
  ];
}

export default function PanditProfilePage() {
  return <PanditProfileClient />;
}
