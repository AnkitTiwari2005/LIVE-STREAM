'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type VideoFit = 'contain' | 'cover';

export const VIDEO_FIT_STORAGE_KEY = 'pd_video_fit';
export const PSEUDO_FULLSCREEN_CLASS = 'pd-pseudo-fullscreen';
const BODY_LOCK_CLASS = 'pd-fullscreen-lock';

function readStoredFit(): VideoFit {
  try {
    const v = typeof window !== 'undefined' ? window.localStorage.getItem(VIDEO_FIT_STORAGE_KEY) : null;
    return v === 'cover' ? 'cover' : 'contain';
  } catch {
    return 'contain';
  }
}

function nativeFullscreenElement(): Element | null {
  if (typeof document === 'undefined') return null;
  const d = document as any;
  return document.fullscreenElement || d.webkitFullscreenElement || null;
}

function isEditableTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el || !el.tagName) return false;
  const tag = el.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable === true;
}

/**
 * Shared player viewport state: Fit/Fill (object-contain / object-cover, persisted) and Fullscreen on the
 * `.player-container` element (so in-player overlays stay visible). Falls back to a CSS "pseudo" fullscreen
 * when native element fullscreen is unavailable or rejected (iOS Safari, some webviews).
 */
export function usePlayerViewport() {
  const playerRef = useRef<HTMLDivElement | null>(null);
  const [videoFit, setVideoFit] = useState<VideoFit>('contain');
  const [isFullscreen, setIsFullscreen] = useState(false);
  const pseudoRef = useRef(false);

  // Hydrate the stored preference after mount (keeps SSR/static export output identical).
  useEffect(() => {
    setVideoFit(readStoredFit());
  }, []);

  const setFit = useCallback((next: VideoFit) => {
    setVideoFit(next);
    try {
      window.localStorage.setItem(VIDEO_FIT_STORAGE_KEY, next);
    } catch {
      // storage unavailable (private mode / blocked): preference just isn't remembered
    }
  }, []);

  const toggleFit = useCallback(() => {
    setVideoFit((prev) => {
      const next: VideoFit = prev === 'contain' ? 'cover' : 'contain';
      try {
        window.localStorage.setItem(VIDEO_FIT_STORAGE_KEY, next);
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const exitPseudo = useCallback(() => {
    pseudoRef.current = false;
    playerRef.current?.classList.remove(PSEUDO_FULLSCREEN_CLASS);
    if (typeof document !== 'undefined') document.body.classList.remove(BODY_LOCK_CLASS);
    setIsFullscreen(false);
  }, []);

  const enterPseudo = useCallback(() => {
    const el = playerRef.current;
    if (!el || el.hasAttribute('data-fs-disabled')) return;
    pseudoRef.current = true;
    el.classList.add(PSEUDO_FULLSCREEN_CLASS);
    document.body.classList.add(BODY_LOCK_CLASS);
    setIsFullscreen(true);
  }, []);

  const exitFullscreen = useCallback(async () => {
    if (pseudoRef.current) {
      exitPseudo();
      return;
    }
    if (nativeFullscreenElement()) {
      try {
        const d = document as any;
        if (document.exitFullscreen) await document.exitFullscreen();
        else if (d.webkitExitFullscreen) await d.webkitExitFullscreen();
      } catch {
        // ignore: fullscreenchange listener keeps state in sync
      }
    }
  }, [exitPseudo]);

  const toggleFullscreen = useCallback(async () => {
    const el = playerRef.current as any;
    if (!el || typeof document === 'undefined') return;
    if (pseudoRef.current) return exitPseudo();
    if (nativeFullscreenElement()) {
      await exitFullscreen();
      return;
    }
    if (el.hasAttribute('data-fs-disabled')) return;
    const request = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!request) return enterPseudo();
    try {
      const r = request.call(el);
      if (r && typeof r.then === 'function') await r;
    } catch {
      enterPseudo();
    }
  }, [enterPseudo, exitFullscreen, exitPseudo]);

  // Keep state in sync with native fullscreen (including the browser's own Esc handling).
  useEffect(() => {
    const onChange = () => {
      const fsEl = nativeFullscreenElement();
      setIsFullscreen(!!fsEl && fsEl === playerRef.current ? true : pseudoRef.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    document.addEventListener('webkitfullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      document.removeEventListener('webkitfullscreenchange', onChange);
    };
  }, []);

  // Escape closes the pseudo fullscreen; "f" toggles fullscreen; double-click on the video surface toggles it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && pseudoRef.current) {
        exitPseudo();
        return;
      }
      if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
        if (isEditableTarget(e.target) || isEditableTarget(document.activeElement)) return;
        const el = playerRef.current;
        if (!el || (el.hasAttribute('data-fs-disabled') && !pseudoRef.current && !nativeFullscreenElement())) return;
        e.preventDefault();
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exitPseudo, toggleFullscreen]);

  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;
    const onDbl = (e: MouseEvent) => {
      if (el.hasAttribute('data-fs-disabled') && !pseudoRef.current && !nativeFullscreenElement()) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('button, a, input, textarea, select, [data-no-fs]')) return;
      void toggleFullscreen();
    };
    el.addEventListener('dblclick', onDbl);
    return () => el.removeEventListener('dblclick', onDbl);
  }, [toggleFullscreen]);

  // Cleanup on unmount: never leave the page scroll-locked or the browser in fullscreen.
  useEffect(() => {
    return () => {
      document.body.classList.remove(BODY_LOCK_CLASS);
      try {
        if (nativeFullscreenElement() === playerRef.current) {
          const d = document as any;
          (document.exitFullscreen || d.webkitExitFullscreen)?.call(document);
        }
      } catch {
        // ignore
      }
    };
  }, []);

  return { playerRef, videoFit, setFit, toggleFit, isFullscreen, toggleFullscreen, exitFullscreen };
}
