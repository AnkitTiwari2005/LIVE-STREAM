export interface ParsedPublicPanditBio {
  cleanBio: string;
  experienceYears: number | null;
}

export const RETIRED_PANDIT_SLUGS = new Set([
  'aarav-sharma',
  'hariram-vyas',
  'vishwanath-bhatt',
  'devrishi',
]);

/**
 * Extracts structured years of experience from KYC-formatted bio headers like
 * `[10 years of experience | Contact: +91-9670842038] Vedic astrology & karmkand`
 * while stripping personal phone/contact details before sending bio text to public APIs.
 */
export function parsePublicPanditBio(rawBio?: string | null): ParsedPublicPanditBio {
  if (!rawBio || typeof rawBio !== 'string') {
    return { cleanBio: '', experienceYears: null };
  }

  let working = rawBio.trim();
  let experienceYears: number | null = null;

  const headerMatch = working.match(/^\[([^\]]+)\]\s*/);
  if (headerMatch) {
    const header = headerMatch[1];
    const expMatch = header.match(/(\d{1,2})\s+years?\s+of\s+experience/i);
    if (expMatch) {
      const parsed = Number.parseInt(expMatch[1], 10);
      if (Number.isFinite(parsed) && parsed >= 0 && parsed <= 99) {
        experienceYears = parsed;
      }
    }

    // Remove the entire KYC metadata header whenever it holds experience, contact label, or phone digits
    if (/\b(?:experience|contact|phone|mobile|whatsapp)\b|\+?\d{6,}/i.test(header)) {
      working = working.slice(headerMatch[0].length);
    }
  }

  // Defense-in-depth scrub of any stray inline contact labels or Indian/international mobile numbers
  working = working
    .replace(/(?:\|\s*)?(?:Contact|Phone|Mobile|WhatsApp|Call)\s*[:=\-–—]\s*\+?\d[\d\s().\-–—]{5,}\d/gi, ' ')
    .replace(/(?:\+91|0091)[\s.-]*\d{5}[\s.-]*\d{5}\b/g, ' ')
    .replace(/(?:\+91|0091)[\s.-]*[6-9]\d{9}\b/g, ' ')
    .replace(/(^|[\s,(|:\-])(?:0?[6-9]\d{9}|[6-9]\d{4}[\s.-]\d{5})\b/g, '$1')
    .replace(/\s*\|\s*(?=$|\])/g, ' ')
    .replace(/^[\s|:,;\-–—]+/, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return {
    cleanBio: working,
    experienceYears,
  };
}
