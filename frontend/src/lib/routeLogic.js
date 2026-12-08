// Client copy of the backend's reverse-match + sort rules, used when working from the offline cache.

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

/**
 * Extract path geometry from a Dijkstra result.
 * Converts edge references into a flat latitude/longitude coordinate array.
 */
export function pathGeometryFromResult(graph, result) {
  if (!graph || !result || !Array.isArray(result.edges)) return [];
  const { nodes } = graph;
  const norm = (pt) => {
    if (!pt) return null;
    if (Array.isArray(pt)) return { latitude: pt[0], longitude: pt[1] };
    if (Number.isFinite(pt.latitude) && Number.isFinite(pt.longitude)) return { latitude: pt.latitude, longitude: pt.longitude };
    if (Number.isFinite(pt.lat) && Number.isFinite(pt.lng)) return { latitude: pt.lat, longitude: pt.lng };
    return null;
  };
  const pts = [];
  for (const e of result.edges) {
    const a = nodes[e.from], b = nodes[e.to];
    const geom = Array.isArray(e.geometry) && e.geometry.length ? e.geometry.map(norm).filter(Boolean) : [norm(a), norm(b)].filter(Boolean);
    for (const pt of geom) {
      const last = pts[pts.length - 1];
      if (!last || last.latitude !== pt.latitude || last.longitude !== pt.longitude) pts.push(pt);
    }
  }
  return pts;
}

/**
 * Resolve the route object to use for navigation.
 * Guards against click/event handlers accidentally passing a DOM event as the route.
 * Returns null when no usable route geometry is available.
 */
export function pickNavigationRoute(routeArg, fallback) {
  const isRoute = (v) => v && typeof v === 'object' && !v.nativeEvent && Array.isArray(v.points) && v.points.length > 0;
  const fromGeometry = (v) => {
    if (!v || typeof v !== 'object' || v.nativeEvent) return null;
    if (Array.isArray(v.geometry) && v.geometry.length > 0) return { ...v, points: v.geometry };
    return null;
  };
  if (isRoute(routeArg)) return routeArg;
  if (isRoute(fallback)) return fallback;
  const g1 = fromGeometry(routeArg); if (g1 && g1.points.length > 0) return g1;
  const g2 = fromGeometry(fallback); if (g2 && g2.points.length > 0) return g2;
  // Accept a fallback that has segments even if points are missing (defensive)
  const hasSegments = (v) => v && typeof v === 'object' && !v.nativeEvent && Array.isArray(v.segments) && v.segments.some((s) => Array.isArray(s) && s.length > 0);
  if (hasSegments(routeArg)) return { ...routeArg, points: routeArg.points || routeArg.segments.flat() };
  if (hasSegments(fallback)) return { ...fallback, points: fallback.points || fallback.segments.flat() };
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