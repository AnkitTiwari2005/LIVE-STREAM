'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocalParticipant } from '@livekit/components-react';
import { Track } from 'livekit-client';

/** The device after `currentId` in `devices` (wraps around). Pure, so it is unit-tested. */
export function pickNextCameraId(devices: { deviceId: string }[], currentId?: string): string | undefined {
  const ids = devices.map((d) => d.deviceId).filter(Boolean);
  if (ids.length < 2) return undefined;
  const i = currentId ? ids.indexOf(currentId) : -1;
  return ids[(i + 1) % ids.length];
}

/** Number of cameras the browser can see (0 when unsupported or not yet permitted). */
export async function countCameras(): Promise<number> {
  try {
    const list = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
    return list.filter((d) => d.kind === 'videoinput').length;
  } catch {
    return 0;
  }
}

/**
 * "Switch camera" for the local participant while publishing (front/back on phones, next webcam on desktops).
 * `canFlip` is true only when the camera is on AND the device has more than one camera.
 * Must be used inside <LiveKitRoom>.
 */
export function useCameraFlip(onError?: (err: any) => void) {
  const { localParticipant, isCameraEnabled } = useLocalParticipant();
  const [canFlip, setCanFlip] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const onErrorRef = useRef(onError);
  onErrorRef.current = onError;

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const n = await countCameras();
      if (!cancelled) setCanFlip(isCameraEnabled && n > 1);
    };
    void refresh();
    navigator.mediaDevices?.addEventListener?.('devicechange', refresh);
    return () => {
      cancelled = true;
      navigator.mediaDevices?.removeEventListener?.('devicechange', refresh);
    };
  }, [isCameraEnabled]);

  const flip = useCallback(async () => {
    if (!localParticipant || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const track: any = localParticipant.getTrackPublication(Track.Source.Camera)?.videoTrack;
      if (!track) return;
      const settings: MediaTrackSettings = track.mediaStreamTrack?.getSettings?.() ?? {};
      if (settings.facingMode === 'user' || settings.facingMode === 'environment') {
        // Phones/tablets: front <-> back.
        await track.restartTrack({ facingMode: settings.facingMode === 'user' ? 'environment' : 'user' });
        const after = track.mediaStreamTrack?.getSettings?.() ?? {};
        if (after.deviceId && settings.deviceId && after.deviceId === settings.deviceId) {
          // Some dual-webcam laptops report facingMode="user" on external webcams; cycle by deviceId if unchanged.
          const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
          const next = pickNextCameraId(list, settings.deviceId);
          if (next) await track.restartTrack({ deviceId: { exact: next } });
        }
      } else {
        // Desktops (no facingMode): next webcam in the list.
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
        const next = pickNextCameraId(list, settings.deviceId);
        if (next) await track.restartTrack({ deviceId: { exact: next } });
      }
    } catch (err: any) {
      onErrorRef.current?.(err);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [localParticipant]);

  return { canFlip, flipBusy: busy, flip };
}
