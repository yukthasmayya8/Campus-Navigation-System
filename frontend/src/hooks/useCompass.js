import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * Compass support where the device exposes it.
 *
 * - Prefers `deviceorientationabsolute` (true-north heading).
 * - Falls back to `deviceorientation` and iOS `webkitCompassHeading`.
 * - iOS 13+ requires an explicit user gesture permission request, exposed here.
 *
 * Returns `heading` in degrees clockwise from north, or null when unavailable.
 * This is an orientation aid only; it is never used to change route geometry or
 * GPS positions.
 */
export function useCompass(active = false) {
  const [heading, setHeading] = useState(null);
  const [available, setAvailable] = useState(false);
  const [permission, setPermission] = useState('unknown');
  const activeRef = useRef(active);
  activeRef.current = active;
  const handlerRef = useRef(null);

  const cleanup = useCallback(() => {
    if (handlerRef.current && typeof window !== 'undefined') {
      window.removeEventListener('deviceorientationabsolute', handlerRef.current);
      window.removeEventListener('deviceorientation', handlerRef.current);
      handlerRef.current = null;
    }
  }, []);

  const start = useCallback(() => {
    if (typeof window === 'undefined' || !('DeviceOrientationEvent' in window)) {
      setAvailable(false);
      setPermission('unsupported');
      return false;
    }
    cleanup();
    const onOrientation = (event) => {
      let value = null;
      if (typeof event.webkitCompassHeading === 'number') value = event.webkitCompassHeading;
      else if (typeof event.alpha === 'number') value = 360 - event.alpha; // alpha is counter-clockwise
      if (Number.isFinite(value)) {
        setHeading(((value % 360) + 360) % 360);
        setAvailable(true);
      }
    };
    handlerRef.current = onOrientation;
    window.addEventListener('deviceorientationabsolute', onOrientation, true);
    window.addEventListener('deviceorientation', onOrientation, true);
    return true;
  }, [cleanup]);

  /** Must be called from a user gesture on iOS 13+. */
  const requestPermission = useCallback(async () => {
    const DOE = typeof window !== 'undefined' ? window.DeviceOrientationEvent : null;
    if (DOE && typeof DOE.requestPermission === 'function') {
      try {
        const result = await DOE.requestPermission();
        setPermission(result);
        if (result === 'granted') start();
        return result === 'granted';
      } catch {
        setPermission('denied');
        return false;
      }
    }
    setPermission('granted');
    return start();
  }, [start]);

  useEffect(() => {
    if (active) {
      const DOE = typeof window !== 'undefined' ? window.DeviceOrientationEvent : null;
      // On iOS the permission prompt must be triggered by a gesture, so only
      // auto-start when no permission API exists (Android/desktop).
      if (!DOE || typeof DOE.requestPermission !== 'function') start();
    } else {
      cleanup();
      setHeading(null);
    }
    return cleanup;
  }, [active, cleanup, start]);

  return { heading, available, permission, requestPermission, supported: typeof window !== 'undefined' && 'DeviceOrientationEvent' in window };
}
