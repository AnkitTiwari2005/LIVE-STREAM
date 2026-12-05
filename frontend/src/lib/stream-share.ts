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

/**
 * Builds a pre-filled WhatsApp share link (`https://api.whatsapp.com/send?text=...`) for a public darshan broadcast.
 */
export function buildPublicWhatsAppShareUrl(
  streamTitle: string,
  streamUrl: string,
  lang: Lang,
  isLive = true,
): string {
  const cleanTitle = (streamTitle || '').trim() || (lang === 'hi' ? 'पवित्र लाइव दर्शन' : 'Sacred Live Darshan');
  const text =
    lang === 'hi'
      ? isLive
        ? `🙏 नमस्ते! परम दर्शन पर लाइव पूजा व दर्शन अभी शुरू हो गए हैं:\n*${cleanTitle}*\n\n🔗 अभी जुड़ें: ${streamUrl}\n\nहर हर महादेव!`
        : `🙏 नमस्ते! परम दर्शन पर होने वाले लाइव पूजा व दर्शन से जुड़ें:\n*${cleanTitle}*\n\n🔗 दर्शन लिंक: ${streamUrl}\n\nहर हर महादेव!`
      : isLive
        ? `🙏 Namaste! Join our live Vedic Pooja & Darshan on Param Darshan right now:\n*${cleanTitle}*\n\n🔗 Watch Live: ${streamUrl}\n\nHar Har Mahadev!`
        : `🙏 Namaste! Join our upcoming live Vedic Pooja & Darshan on Param Darshan:\n*${cleanTitle}*\n\n🔗 Join Link: ${streamUrl}\n\nHar Har Mahadev!`;
  return `https://api.whatsapp.com/send?text=${encodeURIComponent(text)}`;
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
