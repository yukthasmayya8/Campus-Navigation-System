import { haversine, pathLength, splitAtTimeGaps } from './geo.js';

// Normalize any route-like object into { ...route, points:[{latitude,longitude,...}], segments, distanceMeters }.
// This is the single shape used by preview, navigation, and offline fallback.
export function normalizeRoutePoints(route) {
  if (!route || typeof route !== 'object') return [];
  const src = Array.isArray(route.points) && route.points.length ? route.points
    : Array.isArray(route.geometry) && route.geometry.length ? route.geometry
    : Array.isArray(route.segments) && route.segments.length ? route.segments.flat()
    : [];
  const out = [];
  for (const p of src) {
    if (!p) continue;
    const latitude = Number(p.latitude ?? p.lat ?? (Array.isArray(p) ? p[0] : NaN));
    const longitude = Number(p.longitude ?? p.lng ?? (Array.isArray(p) ? p[1] : NaN));
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue;
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue;
    out.push({
      ...p,
      latitude,
      longitude,
      sequenceNumber: p.sequenceNumber ?? p.sequence_number ?? (out.length + 1),
    });
  }
  return out;
}

export function normalizeRoute(route) {
  if (!route || typeof route !== 'object' || route.nativeEvent) return null;
  const points = normalizeRoutePoints(route);
  const segments = Array.isArray(route.segments) && route.segments.some((s) => Array.isArray(s) && s.length)
    ? route.segments.map((seg) => normalizeRoutePoints({ points: seg })).filter((seg) => seg.length)
    : (points.length ? splitAtTimeGaps(points) : []);
  if (!points.length && !segments.length) return null;
  const flat = points.length ? points : segments.flat();
  const distanceMeters = Number.isFinite(route.distanceMeters) ? route.distanceMeters
    : Number.isFinite(route.distance) ? route.distance
    : Number.isFinite(route.distance_m) ? route.distance_m
    : pathLength(flat);
  return { ...route, points: flat, segments, distanceMeters };
}

export function reverseRoute(r) {
  const renum = (a) => [...a].reverse().map((x, i) => ({ ...x, sequenceNumber: i + 1 }));
  return { ...r, sourceLocationId: r.destinationLocationId, destinationLocationId: r.sourceLocationId,
    points: renum(r.points || []), waypoints: renum(r.waypoints || []), reversed: true };
}
const rank = (v, want) => (v === want ? 0 : 1);
const turnCount = (r) => {
  const pts = Array.isArray(r?.points) ? r.points : [];
  if (pts.length < 3) return 0;
  let turns = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const a = pts[i - 1], b = pts[i], c = pts[i + 1];
    if (![a,b,c].every((p) => p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude))) continue;
    const d1 = ((Math.atan2((b.longitude-a.longitude)*Math.cos((a.latitude*Math.PI)/180), b.latitude-a.latitude) * 180/Math.PI)+360)%360;
    const d2 = ((Math.atan2((c.longitude-b.longitude)*Math.cos((b.latitude*Math.PI)/180), c.latitude-b.latitude) * 180/Math.PI)+360)%360;
    let delta = ((d2 - d1 + 540) % 360) - 180;
    if (Math.abs(delta) >= 35) turns++;
  }
  return turns;
};
const num = (v) => (Number.isFinite(v) ? v : Infinity);
export const compareRoutes = (a, b) =>
  rank(a.hasStairs, false) - rank(b.hasStairs, false) || rank(a.hasRamp, true) - rank(b.hasRamp, true) ||
  rank(a.isCovered, true) - rank(b.isCovered, true) || (num(a.distanceMeters) - num(b.distanceMeters)) ||
  (turnCount(a) - turnCount(b)) || ((Number(a.routeId) || 0) - (Number(b.routeId) || 0));

const sameId = (a, b) => String(a) === String(b);

// Build a walking graph from published routes (client-side shard for offline cache).
// The backend does the real graph building; this is a fallback for when the
// offline cache is the only source of route data.
export function buildGraphFromRoutes(routes) {
  const NODE_MERGE_M = 6; // meters: points within this distance become one node

  const rad = (d) => (d * Math.PI) / 180;
  const hav = (a, b) => {
    const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
  };

  const nodes = [];
  const edges = [];

  function findOrCreateNode(lat, lng) {
    for (const n of nodes) {
      if (hav({ lat: n.lat, lng: n.lng }, { lat, lng }) <= NODE_MERGE_M) return n.id;
    }
    const id = nodes.length;
    nodes.push({ id, lat, lng });
    return id;
  }

  for (const route of routes) {
    if (!route || !Array.isArray(route.points) || route.points.length < 2) continue;
    const bidirectional = route.directionality !== 'one_way';
    const pts = route.points;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      if (![a.latitude, a.longitude, b.latitude, b.longitude].every(Number.isFinite)) continue;
      const from = findOrCreateNode(a.latitude, a.longitude);
      const to = findOrCreateNode(b.latitude, b.longitude);
      if (from === to) continue;
      const distance = hav({ lat: a.latitude, lng: a.longitude }, { lat: b.latitude, lng: b.longitude });
      const geometry = [[a.latitude, a.longitude], [b.latitude, b.longitude]];
      edges.push({ id: edges.length, from, to, distance, geometry, routeId: route.routeId, bidirectional });
      if (bidirectional) {
        edges.push({ id: edges.length, from: to, to: from, distance, geometry: [[b.latitude, b.longitude], [a.latitude, a.longitude]], routeId: route.routeId, bidirectional: true });
      }
    }
  }

  // Rebuild adjacency from edge list
  const adj = new Map();
  for (const node of nodes) adj.set(node.id, []);
  for (const edge of edges) {
    if (!adj.has(edge.from)) adj.set(edge.from, []);
    adj.get(edge.from).push(edge);
  }

  return { nodes, edges, adj };
}

export function dijkstra(graph, sourceId, destId) {
  const { nodes, adj } = graph;
  const dist = new Map(nodes.map((n) => [n.id, Infinity]));
  const prev = new Map();
  const visited = new Set();
  dist.set(sourceId, 0);
  // simple priority queue (array-based, fine for campus scale)
  const pq = [{ id: sourceId, d: 0 }];
  while (pq.length) {
    pq.sort((a, b) => a.d - b.d);
    const { id: u } = pq.shift();
    if (visited.has(u)) continue;
    visited.add(u);
    if (u === destId) break;
    for (const e of (adj.get(u) || [])) {
      const v = e.to;
      if (visited.has(v)) continue;
      const alt = dist.get(u) + e.distance;
      if (alt < dist.get(v)) {
        dist.set(v, alt);
        prev.set(v, { node: u, edge: e });
        pq.push({ id: v, d: alt });
      }
    }
  }
  if (!isFinite(dist.get(destId))) return null;
  // reconstruct
  const pathNodes = [];
  const pathEdges = [];
  let cur = destId;
  while (cur !== sourceId) {
    pathNodes.unshift(cur);
    const p = prev.get(cur);
    if (!p) return null;
    pathEdges.unshift(p.edge);
    cur = p.node;
  }
  pathNodes.unshift(sourceId);
  return { nodes: pathNodes, edges: pathEdges, distance: dist.get(destId) };
}

export function pickNavigationRoute(routeArg, fallback) {
  const isUsable = (v) => v && typeof v === 'object' && !v.nativeEvent && Array.isArray(v.points) && v.points.length > 0;
  if (isUsable(routeArg)) return routeArg;
  if (isUsable(fallback)) return fallback;
  for (const c of [routeArg, fallback]) {
    const n = normalizeRoute(c);
    if (n && n.points.length > 0) return n;
  }
  return null;
}

/**
 * Select a recorded route that starts near `position` and ends at `destLoc`.
 * A bidirectional recording may be used in reverse; a one-way recording may not.
 * Also falls back to graph-based routing when no recorded route matches.
 * @param {Array} routes - Published routes from the offline cache
 * @param {Object} fromId - Start location ID
 * @param {Object} toId - Destination location ID
 * @param {Object} graph - Walking graph {nodes, edges, adj} (optional)
 * @returns {Array} Matching routes, or empty array if none found
 */
export function alternativesFrom(routes, fromId, toId, graph) {
  if (!Array.isArray(routes) || fromId == null || toId == null) return [];
  if (String(fromId) === String(toId)) return [];

  // First, try whole-recorded-route alternatives (existing behavior)
  const matches = routes
    .filter((r) => r && r.sourceLocationId != null && r.destinationLocationId != null &&
      ((sameId(r.sourceLocationId, fromId) && sameId(r.destinationLocationId, toId)) ||
        (sameId(r.sourceLocationId, toId) && sameId(r.destinationLocationId, fromId) && r.directionality === 'bidirectional')))
    .map((r) => (sameId(r.sourceLocationId, fromId) ? r : reverseRoute(r)))
    .sort(compareRoutes);

  if (matches.length > 0) return matches;

  // No whole-route match; try graph-based routing if graph is available
  if (graph && graph.nodes && graph.edges && graph.nodes.length > 0 && graph.edges.length > 0) {
    const result = dijkstra(graph, Number(fromId), Number(toId));
    if (result) {
      const points = pathGeometryFromResult(graph, result);
      if (points.length >= 2) {
        return [{
          routeId: `graph-${Date.now()}`,
          routeName: 'Walking network path',
          points,
          segments: [points],
          waypoints: [],
          distanceMeters: result.distance,
          reversed: false,
          directionality: 'bidirectional',
          sourceLabel: 'Verified walking network',
        }];
      }
    }
  }

  return [];
}