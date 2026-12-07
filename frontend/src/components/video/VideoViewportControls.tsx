'use client';

import React from 'react';
import { Maximize2, Minimize2, Expand, Shrink } from 'lucide-react';
import { useLang } from '@/lib/i18n/context';
import type { VideoFit } from './usePlayerViewport';

const BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[36px] min-w-[36px] px-2.5 rounded-full text-[11px] font-bold bg-black/70 hover:bg-black/90 text-white border border-white/20 shadow-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400';

/**
 * Bottom-right pill: Fit/Fill + Fullscreen. Lives inside `.player-container` (so it survives fullscreen) and is a
 * `video-overlay` so theme.css keeps its text white in Surya Day (light) mode.
 */
export function VideoViewportControls({
  videoFit,
  onToggleFit,
  isFullscreen,
  onToggleFullscreen,
  className = 'absolute bottom-3 right-3 z-30',
}: {
  videoFit: VideoFit;
  onToggleFit: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  className?: string;
}) {
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const fitting = videoFit === 'contain';
  const fitLabel = fitting
    ? L('Fill screen (zoom to fill)', 'स्क्रीन भरें (ज़ूम)')
    : L('Fit to screen (show full frame)', 'स्क्रीन में फिट करें (पूरा फ्रेम)');
  const fsLabel = isFullscreen ? L('Exit fullscreen', 'फ़ुलस्क्रीन बंद करें') : L('Fullscreen', 'फ़ुलस्क्रीन');
  return (
    <div className={`video-overlay flex items-center gap-1.5 ${className}`} data-no-fs>
      <button
        type="button"
        onClick={onToggleFit}
        aria-pressed={!fitting}
        aria-label={fitLabel}
        title={fitLabel}
        data-testid="video-fit-toggle"
        className={BTN}
      >
        {fitting ? <Expand className="w-4 h-4" /> : <Shrink className="w-4 h-4" />}
        <span className="hidden xs:inline sm:inline">{fitting ? L('Fit', 'फिट') : L('Fill', 'फ़िल')}</span>
      </button>
      <button
        type="button"
        onClick={onToggleFullscreen}
        aria-pressed={isFullscreen}
        aria-label={fsLabel}
        title={fsLabel}
        data-testid="video-fullscreen-toggle"
        className={BTN}
      >
        {isFullscreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
        <span className="hidden sm:inline">{isFullscreen ? L('Exit', 'बाहर') : L('Fullscreen', 'फ़ुलस्क्रीन')}</span>
      </button>
    </div>
  );
}
