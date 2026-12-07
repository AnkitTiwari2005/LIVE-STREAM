'use client';

import React from 'react';
import { Maximize2, Minimize2, Expand, Shrink, SwitchCamera } from 'lucide-react';
import { useLang } from '@/lib/i18n/context';
import { GHOST_CLICK_MS, REVEAL_TOUCH_ATTR, type VideoFit } from './usePlayerViewport';

const BTN =
  'inline-flex items-center justify-center gap-1.5 min-h-[36px] min-w-[36px] px-2.5 rounded-full text-[11px] font-bold bg-black/70 hover:bg-black/90 text-white border border-white/20 shadow-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-60';

/**
 * Bottom-right pill: Switch camera (only if there is more than one camera), Fit/Fill (only when it would change
 * the picture) and Fullscreen. Hidden until the pointer hovers the player or the player is tapped. It lives inside
 * `.player-container` (so it survives fullscreen) and is a `video-overlay` so theme.css keeps its text white in
 * Surya Day (light) mode.
 */
export function VideoViewportControls({
  videoFit,
  onToggleFit,
  isFullscreen,
  onToggleFullscreen,
  visible = true,
  showFit = true,
  canFlipCamera = false,
  flipBusy = false,
  onFlipCamera,
  className = 'absolute bottom-3 right-3 z-30',
}: {
  videoFit: VideoFit;
  onToggleFit: () => void;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  visible?: boolean;
  showFit?: boolean;
  canFlipCamera?: boolean;
  flipBusy?: boolean;
  onFlipCamera?: () => void;
  className?: string;
}) {
  const { lang } = useLang();
  const L = (en: string, hi: string) => (lang === 'hi' ? hi : en);
  const fitting = videoFit === 'contain';
  const fitLabel = fitting
    ? L('Fill screen (zoom to fill)', 'स्क्रीन भरें (ज़ूम)')
    : L('Fit to screen (show full frame)', 'स्क्रीन में फिट करें (पूरा फ्रेम)');
  const fsLabel = isFullscreen ? L('Exit fullscreen', 'फ़ुलस्क्रीन बंद करें') : L('Fullscreen', 'फ़ुलस्क्रीन');
  const flipLabel = L('Switch camera', 'कैमरा बदलें');

  // Swallow the click that follows the very tap which revealed the controls (otherwise a tap on the spot where a
  // hidden button sits would reveal the bar AND press the button).
  const swallowGhostClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const player = (e.currentTarget as HTMLElement).closest('.player-container') as HTMLElement | null;
    const t = Number(player?.dataset[REVEAL_TOUCH_ATTR] || 0);
    if (t && Date.now() - t < GHOST_CLICK_MS) {
      e.stopPropagation();
      e.preventDefault();
    }
  };

  return (
    <div
      className={`video-overlay flex items-center gap-1.5 transition-opacity duration-200 ${visible ? 'opacity-100' : 'opacity-0 pointer-events-none'} ${className}`}
      data-no-fs
      data-viewport-controls
      data-visible={visible ? 'true' : 'false'}
      onClickCapture={swallowGhostClick}
    >
      {canFlipCamera && onFlipCamera && (
        <button
          type="button"
          onClick={onFlipCamera}
          disabled={flipBusy}
          aria-label={flipLabel}
          title={flipLabel}
          data-testid="video-flip-camera"
          className={BTN}
        >
          <SwitchCamera className="w-4 h-4" />
          <span className="hidden sm:inline">{L('Flip', 'पलटें')}</span>
        </button>
      )}
      {showFit && (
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
          <span className="hidden xs:inline sm:inline">{fitting ? L('Fill', 'फ़िल') : L('Fit', 'फिट')}</span>
        </button>
      )}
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
