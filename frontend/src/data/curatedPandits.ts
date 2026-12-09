import { translatePanditSpecialty, buildPanditRoleSubtitle } from './panditSpecialties';

export interface PublicPanditApiItem {
  id: string;
  userId: string;
  slug: string;
  name: string;
  avatarUrl: string | null;
  bio: string;
  experienceYears?: number | null;
  languages: string[];
  specialties: string[];
  isVerifiedBadge: boolean;
  hasSpecialBadge: boolean;
  specialBadgeTitle?: string | null;
  followerCount?: number;
  createdAt?: string;
}

export interface PanditDirectoryItem {
  id?: string;
  userId?: string;
  slug: string;
  name: string;
  title: string;
  titleHi: string;
  experience: string;
  specialties: string[];
  specialtiesHi: string[];
  languages: string[];
  image: string | null;
  bio: string;
  isVerifiedBadge: boolean;
  hasSpecialBadge: boolean;
  specialBadgeTitle: string;
  followerCount: number;
  createdAt?: string;
  searchKeywords?: string;
}

export const CURATED_PANDITS: PanditDirectoryItem[] = [
  {
    slug: 'rohit-tiwari',
    name: 'पंडित रोहित तिवारी (ज्योतिषाचार्य)',
    title: 'Matrimonial Advisor & Astrologer (Founder)',
    titleHi: 'वैवाहिक परामर्शदाता एवं ज्योतिषाचार्य (संस्थापक)',
    experience: '18 Years Seva',
    specialties: ['Matrimonial Advisor', 'Kundli Milan', 'Vedic Astrology', 'Vivah Sanskar'],
    specialtiesHi: ['वैवाहिक परामर्श', 'कुंडली मिलान', 'वैदिक ज्योतिष', 'विवाह संस्कार'],
    languages: ['Hindi', 'Sanskrit', 'English'],
    image: '/images/pandits/pandit-rohit-tiwari.webp',
    bio: 'Founder of Param Darshan and revered Vedic astrologer based in Delhi. Specialized in Parashari Jyotish, authentic Kundli Milan, Vivah Sanskar vidhi, and auspicious matrimonial alignments.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'संस्थापक एवं मुख्य ज्योतिषाचार्य',
    followerCount: 1420,
    searchKeywords: 'pandit rohit tiwari matrimonial advisor astrologer jyotishacharya founder vivah kundli milan',
  },
  {
    slug: 'santosh-shastri',
    name: 'पंडित संतोष कुमार शास्त्री',
    title: 'Jyotish & Vastu Acharya (Co-Founder)',
    titleHi: 'ज्योतिष एवं वास्तु विशेषज्ञ (सह-संस्थापक)',
    experience: '20 Years Seva',
    specialties: ['Vedic Astrology', 'Vastu Shastra', 'Kundli Milan', 'Grah Shanti'],
    specialtiesHi: ['वैदिक ज्योतिष', 'वास्तु शास्त्र', 'कुंडली मिलान', 'ग्रह शांति'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-santosh-shastri.webp',
    bio: 'Co-Founder of Param Darshan and master of spatial cosmic alignment (Vastu Shastra) and classical Vedic Jyotish.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'सह-संस्थापक एवं वास्तु रत्न',
    followerCount: 1280,
    searchKeywords: 'pandit santosh kumar shastri vastu shastra jyotish co-founder grievance officer astrology grah shanti',
  },
  {
    slug: 'ravi-pathak',
    name: 'पंडित रवि पाठक',
    title: 'Karmakand Acharya',
    titleHi: 'कर्मकाण्ड विशेषज्ञ',
    experience: '12 Years Seva',
    specialties: ['Karmakand', 'Maha Yagya', 'Ganesh Pujan', 'Vedic Anushthan'],
    specialtiesHi: ['कर्मकाण्ड', 'महायज्ञ', 'गणेश पूजन', 'वैदिक अनुष्ठान'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-ravi-pathak.webp',
    bio: 'Dedicated Vedic Purohit specializing in classical Karmakand rituals, Ganesh Aradhana, and sacred havan sankalps.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'कर्मकाण्ड रत्न',
    followerCount: 920,
    searchKeywords: 'pandit ravi pathak karmakand ganesh pujan maha yagya vedic anushthan',
  },
  {
    slug: 'nitin-sharma',
    name: 'पंडित नितिन शर्मा',
    title: 'Karmakand & Sundarkand Specialist',
    titleHi: 'कर्मकाण्ड एवं सुंदरकांड विशेषज्ञ',
    experience: '10 Years Seva',
    specialties: ['Karmakand', 'Sundarkand Path', 'Hanuman Aradhana', 'Vedic Path'],
    specialtiesHi: ['कर्मकाण्ड', 'सुंदरकांड पाठ', 'हनुमान आराधना', 'वैदिक पाठ'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-nitin-sharma.webp',
    bio: 'Accomplished practitioner of Shukla Yajurveda rituals and rhythmic Sundarkand path recitations.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'सुंदरकांड रत्न',
    followerCount: 810,
    searchKeywords: 'pandit nitin sharma karmakand sunderkand sundarkand hanuman chalisa vedic path',
  },
  {
    slug: 'umesh-shastri',
    name: 'पंडित उमेश शास्त्री',
    title: 'Rudrabhishek & Devi Pooja Acharya',
    titleHi: 'रुद्राभिषेक एवं देवी पूजा विशेषज्ञ',
    experience: '16 Years Seva',
    specialties: ['Rudrabhishek', 'Devi Pooja', 'Durga Path', 'Maha Abhishek'],
    specialtiesHi: ['रुद्राभिषेक', 'देवी पूजा', 'दुर्गा पाठ', 'महाभिषेक'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-umesh-shastri.webp',
    bio: 'Venerated Acharya of Shiva-Shakti aradhana conducting Maha Rudrabhishek and Durga Saptashati.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'रुद्राभिषेक शिरोमणि',
    followerCount: 1050,
    searchKeywords: 'pandit umesh shastri rudrabhishek devi pooja durga saptashati chandi path',
  },
  {
    slug: 'kuber-tripathi',
    name: 'आचार्य कुबेर दत्त त्रिपाठी',
    title: 'Jyotish & Karmakand Acharya',
    titleHi: 'ज्योतिष कर्मकाण्ड विशेषज्ञ',
    experience: '14 Years Seva',
    specialties: ['Jyotish', 'Karmakand', 'Bhajan Sandhya', 'Sankalp Seva'],
    specialtiesHi: ['ज्योतिष', 'कर्मकाण्ड', 'भजन संध्या', 'संकल्प सेवा'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/acharya-kuber-tripathi.webp',
    bio: 'Scholar of Sanskrit scriptures consecrating astrological sankalp sevas and devotional bhajan aartis.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'ज्योतिष कर्मकाण्ड भूषण',
    followerCount: 890,
    searchKeywords: 'acharya kuber dutt tripathi jyotish karmakand bhajan sankalp seva',
  },
  {
    slug: 'subhash-shastri',
    name: 'पंडित सुभाष शास्त्री',
    title: 'Satyanarayan Katha, Durga Saptashati, Navgrah & Rudrabhishek Acharya',
    titleHi: 'सत्यनारायण पूजा, दुर्गासप्तशती पाठ, नवग्रह पूजन, रुद्राभिषेक',
    experience: '15 Years Seva',
    specialties: ['Satyanarayan Pooja', 'Durga Saptashati', 'Navgrah Poojan', 'Rudrabhishek'],
    specialtiesHi: ['सत्यनारायण पूजा', 'दुर्गा सप्तशती', 'नवग्रह पूजन', 'रुद्राभिषेक'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-subhash-shastri.webp',
    bio: 'Expert Vedic Acharya presiding over sacred Satyanarayan Katha, Durga Saptashati, and Navgrah dosha shanti.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'वैदिक विद्वान रत्न',
    followerCount: 960,
    searchKeywords: 'pandit subhash shastri satyanarayan pooja durga saptashati navgrah poojan rudrabhishek',
  },
  {
    slug: 'sumit-shastri',
    name: 'पंडित सुमित शास्त्री (कर्मकांड,ज्योतिष)',
    title: 'Karmakand & Jyotish Acharya',
    titleHi: 'कर्मकाण्ड एवं ज्योतिष विशेषज्ञ',
    experience: '11 Years Seva',
    specialties: ['Karmakand', 'Vedic Astrology', 'Pooja Vidhi', 'Kundli Milan'],
    specialtiesHi: ['कर्मकाण्ड', 'वैदिक ज्योतिष', 'पूजा विधि', 'कुंडली मिलान'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-sumit-shastri.webp',
    bio: 'Vedic scholar and priest specializing in Karmakand, classical Vedic ritual poojas, and astrology consultations.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'कर्मकांड एवं ज्योतिष विशेषज्ञ',
    followerCount: 950,
    searchKeywords: 'pandit sumit shastri karmakand jyotish astrology pooja vidhi',
  },
  {
    slug: 'nandkishor-tripathi',
    name: 'पंडित नंदकिशोर त्रिपाठी (कर्मकांड,ज्योतिष)',
    title: 'Karmakand & Jyotish Acharya',
    titleHi: 'कर्मकाण्ड एवं ज्योतिष विशेषज्ञ',
    experience: '13 Years Seva',
    specialties: ['Karmakand', 'Vedic Astrology', 'Graha Shanti', 'Anushthan'],
    specialtiesHi: ['कर्मकाण्ड', 'वैदिक ज्योतिष', 'ग्रह शांति', 'अनुष्ठान'],
    languages: ['Hindi', 'Sanskrit'],
    image: '/images/pandits/pandit-nandkishor-tripathi.webp',
    bio: 'Vedic priest and Astrologer specialized in Shukla Yajurveda rituals, Shanti Hawan, and astrological guidance.',
    isVerifiedBadge: true,
    hasSpecialBadge: true,
    specialBadgeTitle: 'कर्मकांड एवं ज्योतिष विशेषज्ञ',
    followerCount: 920,
    searchKeywords: 'pandit nandkishor tripathi karmakand jyotish astrology graha shanti anushthan',
  },
];

export const CURATED_PANDIT_BY_SLUG: Record<string, PanditDirectoryItem> = Object.fromEntries(
  CURATED_PANDITS.map((p) => [p.slug, p]),
);

const CURATED_ORDER_INDEX: Record<string, number> = Object.fromEntries(
  CURATED_PANDITS.map((p, idx) => [p.slug, idx]),
);

/**
 * Merges live KYC-approved Pandits from `/api/v1/streamers/public` with curated bilingual metadata
 * so every verified Pandit Ji appears on the homepage & search in deterministic order:
 * Founders & curated senior Acharyas first, followed immediately by newly approved Pandits (newest first).
 */
export function mergePublicPanditsDirectory(
  apiPandits: PublicPanditApiItem[],
): PanditDirectoryItem[] {
  if (!Array.isArray(apiPandits) || apiPandits.length === 0) {
    return CURATED_PANDITS;
  }

  const seenSlugs = new Set<string>();
  const merged: PanditDirectoryItem[] = [];

  for (const row of apiPandits) {
    const slug = typeof row?.slug === 'string' ? row.slug.trim().toLowerCase() : '';
    if (!slug || seenSlugs.has(slug)) continue;
    seenSlugs.add(slug);

    const curated = CURATED_PANDIT_BY_SLUG[slug];
    const specialties =
      Array.isArray(row.specialties) && row.specialties.length > 0
        ? row.specialties
        : curated?.specialties || [];

    const matchesCuratedSpecs =
      curated &&
      curated.specialtiesHi.length === specialties.length &&
      specialties.every((s, idx) => curated.specialties[idx] === s);

    const specialtiesHi = matchesCuratedSpecs
      ? curated!.specialtiesHi
      : specialties.map((s) => translatePanditSpecialty(s, 'hi'));

    const experience =
      typeof row.experienceYears === 'number' && Number.isFinite(row.experienceYears) && row.experienceYears > 0
        ? `${row.experienceYears} Years Seva`
        : curated?.experience || '';

    const specialBadgeTitle = (row.specialBadgeTitle || curated?.specialBadgeTitle || 'आचार्य रत्न').trim();

    merged.push({
      id: row.id,
      userId: row.userId,
      slug,
      name: (row.name || curated?.name || 'Verified Pandit Ji').trim(),
      title: curated?.title || buildPanditRoleSubtitle(specialties, 'en', specialBadgeTitle),
      titleHi: curated?.titleHi || buildPanditRoleSubtitle(specialties, 'hi', specialBadgeTitle),
      experience,
      specialties,
      specialtiesHi,
      languages:
        Array.isArray(row.languages) && row.languages.length > 0
          ? row.languages
          : curated?.languages || ['Hindi'],
      image: row.avatarUrl || curated?.image || null,
      bio: (row.bio || curated?.bio || '').trim(),
      isVerifiedBadge: row.isVerifiedBadge ?? true,
      hasSpecialBadge: Boolean(row.hasSpecialBadge),
      specialBadgeTitle,
      followerCount: typeof row.followerCount === 'number' ? row.followerCount : curated?.followerCount || 0,
      createdAt: row.createdAt,
      searchKeywords: curated?.searchKeywords,
    });
  }

  merged.sort((a, b) => {
    const idxA = CURATED_ORDER_INDEX[a.slug];
    const idxB = CURATED_ORDER_INDEX[b.slug];
    const aCurated = idxA !== undefined;
    const bCurated = idxB !== undefined;

    if (aCurated && bCurated) return idxA - idxB;
    if (aCurated) return -1;
    if (bCurated) return 1;

    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    if (timeB !== timeA) return timeB - timeA;
    return a.name.localeCompare(b.name);
  });

  return merged;
}
