/**
 * Dev-only GPS simulator. Replays route points at walking speed through the same
 * onFix callback used by navigator.geolocation.watchPosition.
 * Enabled only when import.meta.env.DEV or ?simulate=1.
 */
import { haversine } from './geo.js';

export function isSimEnabled() {
  try {
    if (import.meta?.env?.DEV && new URLSearchParams(window.location.search).get('simulate') === '1') return true;
    if (new URLSearchParams(window.location.search).get('simulate') === '1' && window.location.hostname === 'localhost') return true;
  } catch {}
  return false;
}

export function createGpsSimulator({ points = [], speedMps = 1.4, onFix, onStatus }) {
  let i = 0;
  let timer = null;
  let running = false;
  const pts = (points || []).filter((p) => Number.isFinite(p.latitude) && Number.isFinite(p.longitude));

  function emit(index, accuracy = 8) {
    const p = pts[index];
    if (!p) return;
    onFix?.({
      coords: {
        latitude: p.latitude,
        longitude: p.longitude,
        accuracy,
        heading: null,
        speed: speedMps,
      },
      timestamp: Date.now(),
    });
  }

  function scheduleNext() {
    if (!running) return;
    if (i >= pts.length) { onStatus?.('Simulation finished.'); running = false; return; }
    // Simulate poor accuracy at start ("indoors"), then good fixes.
    emit(i, i < 3 ? 35 : 8);
    const a = pts[i];
    const b = pts[Math.min(i + 1, pts.length - 1)];
    const d = Math.max(1, haversine(a, b));
    const ms = Math.min(4000, Math.max(700, (d / speedMps) * 1000));
    i += 1;
    timer = setTimeout(scheduleNext, ms);
  }

  return {
    start() {
      if (running || pts.length < 2) return false;
      running = true;
      i = 0;
      onStatus?.('GPS simulator running (dev only).');
      // Emit an initial poor fix (indoors/acquiring) before movement.
      emit(0, 60);
      timer = setTimeout(scheduleNext, 1200);
      return true;
    },
    stop() { running = false; if (timer) clearTimeout(timer); timer = null; },
    get running() { return running; },
  };
}
