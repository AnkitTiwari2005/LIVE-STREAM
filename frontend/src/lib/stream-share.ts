import type { Lang } from './i18n/context';

const DEFAULT_PUBLIC_ORIGIN = (
  process.env.NEXT_PUBLIC_SITE_URL || 'https://paramdarshan.com'
).replace(/\/+$/, '');

/**
 * Builds the canonical public watch URL for a stream (`.../stream/<id>/`) matching `trailingSlash: true`.
 */
export function getPublicStreamUrl(streamId: string, origin?: string): string {
  const cleanId = encodeURIComponent(String(streamId || '').trim());
  const baseOrigin = (
    origin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : DEFAULT_PUBLIC_ORIGIN)
  ).replace(/\/+$/, '');
  return `${baseOrigin}/stream/${cleanId}/`;
}

/** Optional details that make a share message self-explanatory (pooja name is the stream title). */
export interface StreamShareMeta {
  panditName?: string | null;
  scheduledAt?: string | Date | null;
}

const IST = 'Asia/Kolkata';

function istParts(d: Date, locale: string, opts: Intl.DateTimeFormatOptions) {
  const out: Record<string, string> = {};
  for (const p of new Intl.DateTimeFormat(locale, { timeZone: IST, ...opts }).formatToParts(d)) {
    if (p.type !== 'literal') out[p.type] = p.value;
  }
  return out;
}

/**
 * Date + time of a scheduled pooja, always rendered in Indian Standard Time so the message reads the same on
 * every device/time zone. Returns null when the value is missing or invalid.
 */
export function formatScheduledDateAndTime(
  scheduledAt: string | Date | null | undefined,
  lang: Lang,
): { date: string; time: string } | null {
  if (!scheduledAt) return null;
  const d = scheduledAt instanceof Date ? scheduledAt : new Date(scheduledAt);
  if (Number.isNaN(d.getTime())) return null;
  try {
    const hm = istParts(d, 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const h24 = Number(hm.hour) % 24;
    const mm = hm.minute;
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    if (lang === 'hi') {
      const dp = istParts(d, 'hi-IN', { day: 'numeric', month: 'short', year: 'numeric' });
      const period = h24 >= 4 && h24 < 12 ? 'प्रातः' : h24 >= 12 && h24 < 16 ? 'दोपहर' : h24 >= 16 && h24 < 19 ? 'सायं' : 'रात';
      return { date: `${dp.day} ${dp.month} ${dp.year}`, time: `${period} ${h12}:${mm} बजे IST` };
    }
    const dp = istParts(d, 'en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
    // Newer ICU data spells September "Sept" for en-GB; keep every month three letters.
    const month = dp.month === 'Sept' ? 'Sep' : dp.month;
    return { date: `${dp.weekday}, ${dp.day} ${month} ${dp.year}`, time: `${h12}:${mm} ${h24 >= 12 ? 'PM' : 'AM'} IST` };
  } catch {
    return null;
  }
}

function cleanName(name?: string | null): string {
  return (name || '').replace(/\s+/g, ' ').trim();
}

/**
 * Plain-text share message for a PUBLIC stream. Without `meta` (or with an off-air stream that has no valid
 * schedule) the wording is exactly the original four-argument output.
 */
export function buildPublicShareText(
  streamTitle: string,
  streamUrl: string,
  lang: Lang,
  isLive = true,
  meta?: StreamShareMeta,
): string {
  const cleanTitle = (streamTitle || '').trim() || (lang === 'hi' ? 'पवित्र लाइव दर्शन' : 'Sacred Live Darshan');
  const pandit = cleanName(meta?.panditName);
  const when = !isLive ? formatScheduledDateAndTime(meta?.scheduledAt, lang) : null;

  if (when) {
    return lang === 'hi'
      ? `🙏 नमस्ते! परम दर्शन पर आगामी निर्धारित पावन पूजा में आपका सादर स्वागत है:\n\n🪔 पूजा: ${cleanTitle}\n${pandit ? `🙏 पंडित जी: ${pandit}\n` : ''}📅 तिथि: ${when.date}\n⏰ समय: ${when.time}\n\n🔗 जुड़ने का लिंक: ${streamUrl}\n\nकृपया समय पर जुड़ें। हर हर महादेव!`
      : `🙏 Namaste! You are invited to an upcoming scheduled Sacred Pooja on Param Darshan:\n\n🪔 Pooja: ${cleanTitle}\n${pandit ? `🙏 Pandit Ji: ${pandit}\n` : ''}📅 Date: ${when.date}\n⏰ Timings: ${when.time}\n\n🔗 Join Link: ${streamUrl}\n\nPlease join on time. Har Har Mahadev!`;
  }

  const byLine = pandit ? (lang === 'hi' ? `\n🙏 पंडित जी: ${pandit}` : `\n🙏 Pandit Ji: ${pandit}`) : '';
  return lang === 'hi'
    ? isLive
      ? `🙏 नमस्ते! परम दर्शन पर लाइव पूजा व दर्शन अभी शुरू हो गए हैं:\n*${cleanTitle}*${byLine}\n\n🔗 अभी जुड़ें: ${streamUrl}\n\nहर हर महादेव!`
      : `🙏 नमस्ते! परम दर्शन पर होने वाले लाइव पूजा व दर्शन से जुड़ें:\n*${cleanTitle}*${byLine}\n\n🔗 दर्शन लिंक: ${streamUrl}\n\nहर हर महादेव!`
    : isLive
      ? `🙏 Namaste! Join our live Vedic Pooja & Darshan on Param Darshan right now:\n*${cleanTitle}*${byLine}\n\n🔗 Watch Live: ${streamUrl}\n\nHar Har Mahadev!`
      : `🙏 Namaste! Join our upcoming live Vedic Pooja & Darshan on Param Darshan:\n*${cleanTitle}*${byLine}\n\n🔗 Join Link: ${streamUrl}\n\nHar Har Mahadev!`;
}

/**
 * Plain-text invitation for a PRIVATE pooja. Without `meta` the wording is exactly the original private invite.
 */
export function buildPrivateShareText(
  streamTitle: string,
  joinUrl: string,
  lang: Lang,
  meta?: StreamShareMeta,
): string {
  const pandit = cleanName(meta?.panditName);
  const when = formatScheduledDateAndTime(meta?.scheduledAt, lang);
  if (!pandit && !when) {
    return lang === 'hi'
      ? `🙏 नमस्ते! आपको हमारे निजी लाइव पूजा सत्र में आमंत्रित किया गया है:\n*${streamTitle}*\n\n🔗 जुड़ने का लिंक: ${joinUrl}\n\nकृपया समय पर जुड़ें। हर हर महादेव!`
      : `🙏 Namaste! You are invited to attend our private live Pooja session:\n*${streamTitle}*\n\n🔗 Join Link: ${joinUrl}\n\nPlease join on time. Har Har Mahadev!`;
  }
  return lang === 'hi'
    ? `🙏 नमस्ते! आपको हमारे निजी पावन पूजा सत्र में आमंत्रित किया गया है:\n\n🪔 पूजा: ${streamTitle}\n${pandit ? `🙏 पंडित जी: ${pandit}\n` : ''}${when ? `📅 तिथि: ${when.date}\n⏰ समय: ${when.time}\n` : ''}\n🔗 जुड़ने का लिंक: ${joinUrl}\n\nकृपया समय पर जुड़ें। हर हर महादेव!`
    : `🙏 Namaste! You are invited to attend our private Sacred Pooja on Param Darshan:\n\n🪔 Pooja: ${streamTitle}\n${pandit ? `🙏 Pandit Ji: ${pandit}\n` : ''}${when ? `📅 Date: ${when.date}\n⏰ Timings: ${when.time}\n` : ''}\n🔗 Join Link: ${joinUrl}\n\nPlease join on time. Har Har Mahadev!`;
}

export function whatsAppUrlForText(text: string): string {
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
}

/**
 * Builds a pre-filled WhatsApp share link (`https://api.whatsapp.com/send?text=...`) for a public darshan broadcast.
 * `meta` is optional: existing four-argument callers keep their exact output.
 */
export function buildPublicWhatsAppShareUrl(
  streamTitle: string,
  streamUrl: string,
  lang: Lang,
  isLive = true,
  meta?: StreamShareMeta,
): string {
  return whatsAppUrlForText(buildPublicShareText(streamTitle, streamUrl, lang, isLive, meta));
}

/** WhatsApp link for a private pooja invitation (title + pandit + IST date/time + join link). */
export function buildPrivateWhatsAppShareUrl(
  streamTitle: string,
  joinUrl: string,
  lang: Lang,
  meta?: StreamShareMeta,
): string {
  return whatsAppUrlForText(buildPrivateShareText(streamTitle, joinUrl, lang, meta));
}

/**
 * Copies text to clipboard using `navigator.clipboard` with an offscreen-textarea fallback for webviews.
 */
export async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
