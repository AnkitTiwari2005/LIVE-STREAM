import type { Metadata } from 'next';

export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://paramdarshan.com';
export const SITE_NAME = 'Param Darshan';
export const DEFAULT_OG_IMAGE = '/og-image.png';

export interface PageMetadataOptions {
  /** Page segment title (rendered via root `%s | Param Darshan` template). Do NOT include `| Param Darshan`. */
  title?: string;
  /** Full un-templated title (intended for the homepage `/` only). */
  absoluteTitle?: string;
  /** Meta description (keep <= 160 chars for public SEO routes). */
  description: string;
  /** Canonical path relative to SITE_URL (e.g. `/`, `/about/`). Automatically omitted when `noindex` is true. */
  canonicalPath?: string;
  /** Optional override for OpenGraph / Twitter title. */
  socialTitle?: string;
  /** Optional override for OpenGraph / Twitter description. */
  socialDescription?: string;
  /** Prevent search engine indexing and omit canonical alternates. */
  noindex?: boolean;
  /** Optional route keywords. */
  keywords?: string[];
}

function normalizeCanonicalPath(rawPath: string): string {
  if (!rawPath || rawPath === '/') return '/';
  const withLeading = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
  return withLeading.endsWith('/') ? withLeading : `${withLeading}/`;
}

export function buildPageMetadata(options: PageMetadataOptions): Metadata {
  const {
    title,
    absoluteTitle,
    description,
    canonicalPath,
    socialTitle,
    socialDescription,
    noindex = false,
    keywords,
  } = options;

  const baseTitle = absoluteTitle || title || SITE_NAME;
  if (title && /\|\s*Param Darshan\s*$/i.test(title)) {
    throw new Error(`Page title "${title}" already contains "| Param Darshan"; root template adds it automatically.`);
  }

  const fullTitle =
    absoluteTitle || (title ? `${title} | ${SITE_NAME}` : SITE_NAME);

  const normalizedCanonical =
    !noindex && canonicalPath ? normalizeCanonicalPath(canonicalPath) : undefined;

  const ogUrl = normalizedCanonical
    ? normalizedCanonical === '/'
      ? SITE_URL
      : `${SITE_URL}${normalizedCanonical}`
    : canonicalPath
      ? `${SITE_URL}${normalizeCanonicalPath(canonicalPath)}`
      : SITE_URL;

  const resolvedSocialTitle = socialTitle || fullTitle;
  const resolvedSocialDescription = socialDescription || description;

  return {
    title: absoluteTitle ? { absolute: absoluteTitle } : baseTitle,
    description,
    ...(keywords ? { keywords } : {}),
    ...(normalizedCanonical ? { alternates: { canonical: normalizedCanonical } } : {}),
    robots: noindex
      ? {
          index: false,
          follow: false,
          googleBot: { index: false, follow: false },
        }
      : {
          index: true,
          follow: true,
          googleBot: {
            index: true,
            follow: true,
            'max-video-preview': -1,
            'max-image-preview': 'large',
            'max-snippet': -1,
          },
        },
    openGraph: {
      type: 'website',
      locale: 'en_IN',
      siteName: SITE_NAME,
      url: ogUrl,
      title: resolvedSocialTitle,
      description: resolvedSocialDescription,
      images: [
        {
          url: DEFAULT_OG_IMAGE,
          width: 1200,
          height: 630,
          alt: `${SITE_NAME} - Sacred Live Pooja, Aarti & Vedic Astrology`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: resolvedSocialTitle,
      description: resolvedSocialDescription,
      images: [DEFAULT_OG_IMAGE],
    },
  };
}
