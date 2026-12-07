'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type VideoFit = 'contain' | 'cover';

export const VIDEO_FIT_STORAGE_KEY = 'pd_video_fit';
export const PSEUDO_FULLSCREEN_CLASS = 'pd-pseudo-fullscreen';
const BODY_LOCK_CLASS = 'pd-fullscreen-lock';
/** Hover: controls hide this long after the pointer stops moving. Touch: this long after a tap. */
export const CONTROLS_IDLE_MS = 2500;
export const CONTROLS_TOUCH_IDLE_MS = 3500;
/** A click arriving this soon after a touch-reveal is the "ghost click" of that same tap and must be ignored. */
export const GHOST_CLICK_MS = 450;
export const REVEAL_TOUCH_ATTR = 'pdRevealTouch';
/** Fit/Fill only changes anything when the video frame and the player box have noticeably different shapes. */
export const FIT_ASPECT_TOLERANCE = 0.03;

/** True when Fit (letterbox) and Fill (crop) would look different. Pure, so it is unit-tested. */
export function aspectsDiffer(videoW: number, videoH: number, boxW: number, boxH: number): boolean {
  if (!(videoW > 0 && videoH > 0 && boxW > 0 && boxH > 0)) return false;
  const v = videoW / videoH;
  const b = boxW / boxH;
  return Math.abs(v - b) / b > FIT_ASPECT_TOLERANCE;
}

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

const INTERACTIVE = 'button, a, input, textarea, select, [data-no-fs]';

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
  // Controls are hidden until the pointer hovers the video (mouse) or the video is tapped (touch).
  const [controlsVisible, setControlsVisible] = useState(false);
  const visibleRef = useRef(false);
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const touchDownRef = useRef<{ x: number; y: number } | null>(null);
  const [fitMatters, setFitMatters] = useState(false);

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

  // Show-on-hover / tap-to-toggle for the controls. Re-attached each render (like the dblclick effect) so it also
  // works when the player container mounts late; timer state lives in refs so nothing is lost between renders.
  useEffect(() => {
    const el = playerRef.current;
    if (!el) return;
    const setVisible = (v: boolean) => {
      if (visibleRef.current === v) return;
      visibleRef.current = v;
      setControlsVisible(v);
    };
    const clearTimer = () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    };
    const keepOpen = () => {
      try {
        const active = document.activeElement as HTMLElement | null;
        if (active && el.contains(active) && active.matches(':focus-visible')) return true; // keyboard user is on a button
        return !!el.querySelector('[data-viewport-controls]:hover'); // pointer is resting on the controls
      } catch {
        return false;
      }
    };
    const scheduleHide = (ms: number) => {
      clearTimer();
      hideTimerRef.current = setTimeout(() => {
        if (keepOpen()) return scheduleHide(ms);
        setVisible(false);
      }, ms);
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      setVisible(true);
      scheduleHide(CONTROLS_IDLE_MS);
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      clearTimer();
      if (!keepOpen()) setVisible(false);
    };
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      touchDownRef.current = { x: e.clientX, y: e.clientY };
    };
    const onUp = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      const start = touchDownRef.current;
      touchDownRef.current = null;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 12) {
        return; // Page scroll/swipe gesture: do not toggle player controls
      }
      const target = e.target as HTMLElement | null;
      if (target?.closest?.(INTERACTIVE)) {
        if (visibleRef.current) scheduleHide(CONTROLS_TOUCH_IDLE_MS);
        return;
      }
      if (visibleRef.current) {
        clearTimer();
        setVisible(false);
      } else {
        // The browser sends a click to whatever is under the finger right after this tap; remember the reveal so
        // the controls can swallow that click instead of pressing a button that only just became visible.
        el.dataset[REVEAL_TOUCH_ATTR] = String(Date.now());
        setVisible(true);
        scheduleHide(CONTROLS_TOUCH_IDLE_MS);
      }
    };
    const onFocusIn = () => {
      setVisible(true);
      scheduleHide(CONTROLS_IDLE_MS);
    };
    const onFocusOut = () => scheduleHide(CONTROLS_IDLE_MS);
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('focusin', onFocusIn);
    el.addEventListener('focusout', onFocusOut);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('focusin', onFocusIn);
      el.removeEventListener('focusout', onFocusOut);
    };
  });

  // Fit/Fill is only offered when it would change what you see (video shape != player shape).
  useEffect(() => {
    let observedEl: HTMLElement | null = null;
    let ro: ResizeObserver | null = null;

    const measure = () => {
      const el = playerRef.current;
      if (!el) return;
      if (typeof ResizeObserver !== 'undefined' && el !== observedEl) {
        ro?.disconnect();
        ro = new ResizeObserver(() => measure());
        ro.observe(el);
        observedEl = el;
      }
      let best: HTMLVideoElement | null = null;
      let bestArea = 0;
      el.querySelectorAll('video').forEach((v) => {
        if (v.videoWidth > 0 && v.videoHeight > 0) {
          const area = v.clientWidth * v.clientHeight;
          if (area > bestArea) {
            bestArea = area;
            best = v;
          }
        }
      });
      const b = best as HTMLVideoElement | null;
      setFitMatters(!!b && aspectsDiffer(b.videoWidth, b.videoHeight, b.clientWidth, b.clientHeight));
    };
    measure();
    const id = window.setInterval(measure, 1000);
    const el = playerRef.current;
    el?.addEventListener('loadedmetadata', measure, true);
    el?.addEventListener('resize', measure, true);
    document.addEventListener('fullscreenchange', measure);
    document.addEventListener('webkitfullscreenchange', measure);
    window.addEventListener('resize', measure);
    return () => {
      ro?.disconnect();
      window.clearInterval(id);
      el?.removeEventListener('loadedmetadata', measure, true);
      el?.removeEventListener('resize', measure, true);
      document.removeEventListener('fullscreenchange', measure);
      document.removeEventListener('webkitfullscreenchange', measure);
      window.removeEventListener('resize', measure);
    };
  }, [isFullscreen]);

  // Cleanup on unmount: never leave the page scroll-locked or the browser in fullscreen.
  useEffect(() => {
    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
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

  return { playerRef, videoFit, setFit, toggleFit, isFullscreen, toggleFullscreen, exitFullscreen, controlsVisible, fitMatters };
}
