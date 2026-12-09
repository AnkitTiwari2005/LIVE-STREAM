import type { Lang } from '@/lib/i18n/context';

export const PANDIT_SPECIALTY_HI: Record<string, string> = {
  'Matrimonial Advisor': 'वैवाहिक परामर्श',
  'Kundli Milan': 'कुंडली मिलान',
  'Kundli Matching / Astrology': 'कुंडली मिलान / ज्योतिष',
  'Vedic Astrology': 'वैदिक ज्योतिष',
  'Vivah Sanskar': 'विवाह संस्कार',
  'Marriage Rituals': 'विवाह संस्कार',
  'Vastu Shastra': 'वास्तु शास्त्र',
  'Vastu Consultation': 'वास्तु परामर्श',
  'Grah Shanti': 'ग्रह शांति',
  'Graha Shanti': 'ग्रह शांति',
  Karmakand: 'कर्मकाण्ड',
  'Maha Yagya': 'महायज्ञ',
  'Havan & Yagya': 'हवन व यज्ञ',
  'Ganesh Pujan': 'गणेश पूजन',
  'Ganesh Puja': 'गणेश पूजा',
  'Vedic Anushthan': 'वैदिक अनुष्ठान',
  'Vedic Pooja': 'वैदिक पूजा',
  'Sundarkand Path': 'सुंदरकांड पाठ',
  'Hanuman Aradhana': 'हनुमान आराधना',
  'Vedic Path': 'वैदिक पाठ',
  Rudrabhishek: 'रुद्राभिषेक',
  'Devi Pooja': 'देवी पूजा',
  'Durga Path': 'दुर्गा पाठ',
  'Durga Puja': 'दुर्गा पूजा',
  'Maha Abhishek': 'महाभिषेक',
  Jyotish: 'ज्योतिष',
  'Bhajan Sandhya': 'भजन संध्या',
  'Sankalp Seva': 'संकल्प सेवा',
  'Satyanarayan Pooja': 'सत्यनारायण पूजा',
  'Satyanarayan Katha': 'सत्यनारायण कथा',
  'Durga Saptashati': 'दुर्गा सप्तशती',
  'Navgrah Poojan': 'नवग्रह पूजन',
  'Navagraha Puja': 'नवग्रह पूजा',
  'Pooja Vidhi': 'पूजा विधि',
  Anushthan: 'अनुष्ठान',
  'Griha Pravesh': 'गृह प्रवेश',
  'Naming Ceremony (Naamkaran)': 'नामकरण संस्कार',
  'Pitru Paksha Rituals': 'पितृ पक्ष अनुष्ठान',
  'Lakshmi Puja': 'लक्ष्मी पूजा',
  'Shiv Puja': 'शिव पूजा',
  'Surya Puja': 'सूर्य पूजा',
  'Planetary Remedies': 'ग्रह शांति उपाय',
  Numerology: 'अंक ज्योतिष',
  Palmistry: 'हस्तरेखा विज्ञान',
  'Tarot & Prashna Jyotish': 'टैरो व प्रश्न ज्योतिष',
};

export function translatePanditSpecialty(specialty: string, lang: Lang): string {
  if (lang !== 'hi') return specialty;
  return PANDIT_SPECIALTY_HI[specialty] || specialty;
}

export function buildPanditRoleSubtitle(
  specialties: string[] | undefined,
  lang: Lang,
  specialBadgeTitle?: string | null,
): string {
  const cleanSpecs = Array.isArray(specialties) ? specialties.filter((s) => typeof s === 'string' && s.trim()) : [];
  if (cleanSpecs.length > 0) {
    return cleanSpecs
      .slice(0, 2)
      .map((s) => translatePanditSpecialty(s, lang))
      .join(' • ');
  }
  if (specialBadgeTitle && specialBadgeTitle.trim()) {
    return specialBadgeTitle.trim();
  }
  return lang === 'hi' ? 'सत्यापित वैदिक आचार्य' : 'Verified Vedic Acharya';
}
