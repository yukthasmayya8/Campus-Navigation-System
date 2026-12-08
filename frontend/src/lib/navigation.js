import { haversine } from './geo.js';

const toRad = (d) => (d * Math.PI) / 180;
const toDeg = (r) => (r * 180) / Math.PI;

export function bearingDeg(a, b) {
  if (!a || !b) return 0;
  const lat1 = toRad(a.latitude); const lat2 = toRad(b.latitude);
  const dLng = toRad((b.longitude ?? 0) - (a.longitude ?? 0));
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function turnDelta(prev, next) {
  let d = ((next - prev + 540) % 360) - 180;
  if (d < -180) d += 360;
  return d; // +right, -left
}

function classifyTurn(delta) {
  const a = Math.abs(delta);
  if (a < 25) return { type: 'straight', label: 'Continue straight', icon: '↑' };
  if (a < 60) return delta > 0 ? { type: 'slight_right', label: 'Bear right', icon: '↗' } : { type: 'slight_left', label: 'Bear left', icon: '↖' };
  if (a < 120) return delta > 0 ? { type: 'right', label: 'Turn right', icon: '→' } : { type: 'left', label: 'Turn left', icon: '←' };
  return delta > 0 ? { type: 'sharp_right', label: 'Turn sharply right', icon: '↱' } : { type: 'sharp_left', label: 'Turn sharply left', icon: '↰' };
}

function pointAt(points, i) {
  const p = points[i];
  if (!p) return null;
  const lat = p.latitude ?? p.lat;
  const lng = p.longitude ?? p.lng;
  return (Number.isFinite(lat) && Number.isFinite(lng)) ? { latitude: lat, longitude: lng } : null;
}

/**
 * Build turn-by-turn maneuvers from actual route geometry.
 * Distances are meters from route start along the polyline.
 */
export function buildManeuvers(points = []) {
  const pts = (Array.isArray(points) ? points : []).map((_, i) => pointAt(points, i)).filter(Boolean);
  if (pts.length < 2) return [];

  // cumulative distances from start
  const cum = [0];
  for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + haversine(pts[i - 1], pts[i]));
  const total = cum[cum.length - 1];

  const maneuvers = [{ at: 0, type: 'start', label: 'Head toward the route', icon: '↑', latitude: pts[0].latitude, longitude: pts[0].longitude }];

  // Find significant direction changes. Use look-ahead to avoid GPS jitter.
  let lastBearing = null;
  let lastTurnAt = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    // bearing into this point (from previous meaningful point)
    let back = i - 1;
    while (back > 0 && haversine(pts[back], pts[i]) < 4) back--;
    let forward = i + 1;
    while (forward < pts.length - 1 && haversine(pts[i], pts[forward]) < 4) forward++;
    const inSeg = haversine(pts[back], pts[i]);
    const outSeg = haversine(pts[i], pts[forward]);
    if (inSeg < 3 || outSeg < 3) continue;
    const bIn = bearingDeg(pts[back], pts[i]);
    const bOut = bearingDeg(pts[i], pts[forward]);
    const delta = turnDelta(bIn, bOut);
    const cls = classifyTurn(delta);
    if (cls.type === 'straight') continue;
    if ((cum[i] - lastTurnAt) < 12) continue; // avoid noisy duplicate turns
    maneuvers.push({ at: cum[i], ...cls, latitude: pts[i].latitude, longitude: pts[i].longitude, delta: Math.round(delta) });
    lastTurnAt = cum[i];
    lastBearing = bOut;
  }

  maneuvers.push({ at: total, type: 'arrive', label: 'Arrive at destination', icon: '⚑', latitude: pts[pts.length - 1].latitude, longitude: pts[pts.length - 1].longitude });
  return maneuvers;
}

export function getNavigationCue(maneuvers = [], totalDistance = 0, remainingMeters = 0) {
  if (!Array.isArray(maneuvers) || maneuvers.length === 0) return null;
  const traveled = Math.max(0, Math.min(totalDistance, totalDistance - Math.max(0, remainingMeters)));
  // Current maneuver = last maneuver whose "at" we've passed (with small tolerance)
  let currentIdx = 0;
  for (let i = 0; i < maneuvers.length; i++) {
    if (traveled + 8 >= maneuvers[i].at) currentIdx = i;
  }
  // Next maneuver = next after current that is still ahead
  let nextIdx = -1;
  for (let i = currentIdx + 1; i < maneuvers.length; i++) {
    if (maneuvers[i].at > traveled - 5) { nextIdx = i; break; }
  }
  if (nextIdx === -1) nextIdx = maneuvers.length - 1;
  let next = maneuvers[nextIdx];
  const current = maneuvers[currentIdx];
  let distanceToNext = Math.max(0, next.at - traveled);

  // On long straight routes with no intermediate turns, show a continue cue until near destination.
  if (next.type === 'arrive' && distanceToNext > 25) {
    next = { ...next, type: 'straight', label: 'Continue along the recorded route', icon: '↑' };
  }

  return { current, next, distanceToNext, traveled, totalDistance };
}

export function formatTurnDistance(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1) return 'now';
  if (meters < 100) return `in ${Math.round(meters)} m`;
  if (meters < 1000) return `in ${Math.round(meters / 10) * 10} m`;
  return `in ${(meters / 1000).toFixed(1)} km`;
}
