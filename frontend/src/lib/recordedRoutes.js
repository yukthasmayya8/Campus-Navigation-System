/**
 * Alternatives are WHOLE published recordings, never synthesised paths.
 * No graph search, no invented geometry, no indoor routing.
 */
import { haversine, pathLength, splitAtTimeGaps } from './geo.js';

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

/** Reverse a gap-split recording without changing the stored geometry. */
function reverseSegments(segments) {
  return segments.slice().reverse().map((s) => s.slice().reverse());
}

/**
 * Select a recorded route that starts near `position` and ends at `destLoc`.
 * A bidirectional recording may be used in reverse; a one-way recording may not.
 */
export function findRecordedRouteFromPosition(routes = [], position, destLoc, {
  maxSnapM = 40,
  excludeRouteId = null,
} = {}) {
  if (!position || !destLoc || !Number.isFinite(position.latitude) || !Number.isFinite(position.longitude)) return null;
  const matches = [];
  for (const route of routes) {
    if (!route || sameId(route.routeId, excludeRouteId)) continue;
    if (!Array.isArray(route.points) || route.points.length < 2) continue;
    const forward = sameId(route.destinationLocationId, destLoc.locationId ?? destLoc.id);
    const reverse = !forward && route.directionality !== 'one_way'
      && sameId(route.sourceLocationId, destLoc.locationId ?? destLoc.id);
    if (!forward && !reverse) continue;

    const points = forward ? route.points : route.points.slice().reverse();
    const storedSegments = Array.isArray(route.segments) && route.segments.length ? route.segments : null;
    const segments = storedSegments
      ? (forward ? storedSegments : reverseSegments(storedSegments))
      : splitAtTimeGaps(points);
    const start = points[0];
    if (!start || !Number.isFinite(start.latitude)) continue;
    const startMatchMeters = haversine(position, start);
    if (startMatchMeters > maxSnapM) continue;
    matches.push({
      routeId: route.routeId,
      routeName: route.routeName,
      points, // exact stored coordinates (reversed order only for bidirectional)
      segments,
      waypoints: route.waypoints || [],
      distanceMeters: Number.isFinite(route.distanceMeters) ? route.distanceMeters : pathLength(points),
      reversed: reverse,
      directionality: route.directionality,
      startMatchMeters: Math.round(startMatchMeters),
      sourceLabel: 'Recorded path',
    });
  }
  if (!matches.length) return null;
  return matches.sort((a, b) => a.startMatchMeters - b.startMatchMeters || a.routeId - b.routeId)[0];
}
