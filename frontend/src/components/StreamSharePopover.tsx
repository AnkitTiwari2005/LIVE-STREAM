'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Share2, Copy, Check, Lock, Link2 } from 'lucide-react';
import { useLang } from '@/lib/i18n/context';
import { useToast } from '@/components/Toast';
import { apiFetch } from '@/lib/api';
import {
  buildPrivateShareText,
  buildPublicShareText,
  copyTextWithFallback,
  getPublicStreamUrl,
  whatsAppUrlForText,
} from '@/lib/stream-share';

interface StreamSharePopoverProps {
  streamId: string;
  title: string;
  panditName?: string | null;
  scheduledAt?: string | null;
  /** True while the stream is on air (message says "live now"); false for scheduled streams. */
  isLive?: boolean;
  /** PRIVATE streams share their secret join link (fetched on demand, never created with a password-less default here). */
  isPrivate?: boolean;
  className?: string;
}

/**
 * Compact Share control for stream cards. The share options open INLINE under the button (not as a floating
 * popover) so they can never be clipped by `overflow-hidden` cards or run off a narrow phone screen.
 */
export function StreamSharePopover({
  streamId,
  title,
  panditName,
  scheduledAt,
  isLive = false,
  isPrivate = false,
  className = '',
}: StreamSharePopoverProps) {
  const { lang, t: L } = useLang();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [privateInfo, setPrivateInfo] = useState<{ joinUrl: string; hasPassword: boolean } | null>(null);
  const [failed, setFailed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCanNativeShare(typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function');
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  const loadPrivateLink = async () => {
    if (privateInfo || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      // Same call the Studio page already makes: with only a streamId the backend re-uses the existing active link.
      const data: any = await apiFetch('/private-links', { method: 'POST', body: JSON.stringify({ streamId }) });
      if (data?.joinUrl) setPrivateInfo({ joinUrl: String(data.joinUrl), hasPassword: !!data.hasPassword });
      else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next && isPrivate) void loadPrivateLink();
  };

  const meta = { panditName, scheduledAt };
  const url = isPrivate ? privateInfo?.joinUrl : getPublicStreamUrl(streamId);
  const text = url
    ? isPrivate
      ? buildPrivateShareText(title, url, lang, meta)
      : buildPublicShareText(title, url, lang, isLive, meta)
    : '';

  const copy = async () => {
    if (!url) return;
    const ok = await copyTextWithFallback(url);
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
      toast.success(L('Link copied!', 'लिंक कॉपी हो गया!'));
    } else {
      toast.error(L('Copy failed. Please copy the link manually.', 'कॉपी नहीं हो सका। कृपया लिंक मैन्युअल रूप से कॉपी करें।'));
    }
  };

  const nativeShare = async () => {
    if (!url) return;
    try {
      await (navigator as any).share({ title, text, url });
    } catch {
      // user dismissed the share sheet
    }
  };

  return (
    <div className={`w-full ${className}`} data-testid="stream-share">
      <button
        type="button"
        aria-expanded={open}
        data-testid="stream-share-btn"
        onClick={toggle}
        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-white transition-colors shadow-sm ${
          open ? 'bg-emerald-700 hover:bg-emerald-600 ring-2 ring-emerald-500/40' : 'bg-green-700 hover:bg-green-600'
        }`}
      >
        <Share2 className="w-3.5 h-3.5" /> {L('Share', 'साझा करें')}
      </button>

      {open && (
        <div
          data-testid="stream-share-tray"
          className="mt-2.5 rounded-xl bg-white dark:bg-stone-900 border border-stone-200 dark:border-gold/30 p-3 space-y-2.5 text-stone-900 dark:text-white shadow-lg"
        >
          {isPrivate && busy && (
            <p className="text-xs text-stone-600 dark:text-stone-300">{L('Preparing private link...', 'निजी लिंक तैयार हो रहा है...')}</p>
          )}
          {isPrivate && failed && (
            <p role="alert" className="text-xs text-red-700 dark:text-red-300">
              {L('Could not prepare the private link. Please open the studio and try again.', 'निजी लिंक तैयार नहीं हो सका। कृपया स्टूडियो खोलकर पुनः प्रयास करें।')}
            </p>
          )}

          {url && (
            <>
              <div className="flex items-center gap-1.5 rounded-lg bg-stone-100 dark:bg-stone-950 border border-stone-200 dark:border-stone-700 px-2.5 py-1.5">
                <Link2 className="w-3.5 h-3.5 shrink-0 text-stone-500 dark:text-stone-400" />
                <span data-testid="stream-share-url" className="text-[11px] text-stone-700 dark:text-stone-300 truncate select-all">
                  {url}
                </span>
              </div>

              {isPrivate && privateInfo?.hasPassword && (
                <p className="flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-300">
                  <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  <span>{L('This private link is password-protected. Send the password to devotees separately.', 'यह निजी लिंक पासवर्ड से सुरक्षित है। पासवर्ड भक्तों को अलग से भेजें।')}</span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={whatsAppUrlForText(text)}
                  target="_blank"
                  rel="noopener noreferrer"
                  data-testid="stream-share-whatsapp"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-green-700 hover:bg-green-600 text-white text-xs font-bold transition-colors"
                >
                  <Share2 className="w-3.5 h-3.5" /> {L('Share on WhatsApp', 'व्हाट्सऐप पर साझा करें')}
                </a>
                <button
                  type="button"
                  onClick={copy}
                  data-testid="stream-share-copy"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-600 text-xs font-bold transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? L('Copied', 'कॉपी हुआ') : L('Copy Link', 'लिंक कॉपी करें')}
                </button>
                {canNativeShare && (
                  <button
                    type="button"
                    onClick={nativeShare}
                    data-testid="stream-share-native"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-stone-100 hover:bg-stone-200 dark:bg-stone-800 dark:hover:bg-stone-700 text-stone-900 dark:text-stone-100 border border-stone-300 dark:border-stone-600 text-xs font-bold transition-colors"
                  >
                    {L('More', 'अन्य')}
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
