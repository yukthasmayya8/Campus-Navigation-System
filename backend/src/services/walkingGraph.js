const config = require('../config');
const { query, withTransaction } = require('../db');
const { haversine } = require('../utils/geo');

const NODE_MERGE_M = 6; // meters: points within this distance become one node

/**
 * Build a connected walking graph from published routes.
 * Nodes = verified junctions/intersections/connected points.
 * Edges = walkable path segments with preserved GPS geometry and distance.
 *
 * @param {Array} routes - Array of route objects from publishedForOffline()
 * @returns {{nodes: Array<{id, lat, lng}>, edges: Array<{id, from, to, distance, geometry: [{lat,lng},...], routeId, bidirectional}>}}
 */
function buildWalkingGraph(routes) {
  const nodes = []; // {id, lat, lng, locationId?}
  const edges = []; // {id, from, to, distance, geometry: [{lat,lng},...], routeId, bidirectional}
  const nodeByLocation = new Map(); // locationId -> node id (shared landmarks)

  function findOrCreateNode(lat, lng, locationId = null) {
    if (locationId != null) {
      const key = Number(locationId);
      if (nodeByLocation.has(key)) return nodeByLocation.get(key);
    }
    // Find existing node within NODE_MERGE_M meters
    for (const n of nodes) {
      if (haversine({ lat: n.lat, lng: n.lng }, { lat, lng }) <= NODE_MERGE_M) {
        if (locationId != null && n.locationId == null) {
          n.locationId = Number(locationId);
          nodeByLocation.set(Number(locationId), n.id);
        }
        return n.id;
      }
    }
    const id = nodes.length;
    nodes.push({ id, lat, lng, locationId: locationId == null ? null : Number(locationId) });
    if (locationId != null) nodeByLocation.set(Number(locationId), id);
    return id;
  }

  for (const route of routes) {
    if (!route || !Array.isArray(route.points) || route.points.length < 2) continue;
    const bidirectional = route.directionality !== 'one_way';
    const pts = route.points;
    const usable = [];
    pts.forEach((p, index) => {
      if (p && Number.isFinite(p.latitude) && Number.isFinite(p.longitude)) usable.push({ p, index });
    });
    if (usable.length < 2) continue;

    // Landmarks (source, waypoints, destination) are graph anchors. Because the
    // same locationId maps to one node, a single continuous recording split at
    // B/C/D automatically enables A→E, E→A, B→D, C→E, … without re-recording.
    const anchors = [];
    const addAnchor = (locationId, lat, lng) => {
      if (locationId == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
      if (!anchors.some((a) => Number(a.locationId) === Number(locationId))) {
        anchors.push({ locationId: Number(locationId), lat, lng });
      }
    };
    if (route.sourceLocation) addAnchor(route.sourceLocation.locationId, route.sourceLocation.latitude, route.sourceLocation.longitude);
    (route.waypoints || []).forEach((w) => addAnchor(w.locationId, w.latitude, w.longitude));
    if (route.destinationLocation) addAnchor(route.destinationLocation.locationId, route.destinationLocation.latitude, route.destinationLocation.longitude);

    // Snap each landmark to its nearest recorded point (one anchor per point).
    const anchorByPoint = new Map();
    for (const a of anchors) {
      let best = null;
      for (const u of usable) {
        const d = haversine({ lat: a.lat, lng: a.lng }, { lat: u.p.latitude, lng: u.p.longitude });
        if (!best || d < best.d) best = { d, index: u.index };
      }
      if (best && !anchorByPoint.has(best.index)) anchorByPoint.set(best.index, a);
    }

    const pointNodeIds = new Map();
    for (const u of usable) {
      const anchor = anchorByPoint.get(u.index);
      pointNodeIds.set(u.index, anchor
        ? findOrCreateNode(u.p.latitude, u.p.longitude, anchor.locationId)
        : findOrCreateNode(u.p.latitude, u.p.longitude));
    }

    for (let k = 0; k < usable.length - 1; k++) {
      const a = usable[k], b = usable[k + 1];
      const from = pointNodeIds.get(a.index);
      const to = pointNodeIds.get(b.index);
      if (from === to) continue;

      const distance = haversine(
        { lat: a.p.latitude, lng: a.p.longitude },
        { lat: b.p.latitude, lng: b.p.longitude },
      );
      const geometry = [{ latitude: a.p.latitude, longitude: a.p.longitude }, { latitude: b.p.latitude, longitude: b.p.longitude }];

      edges.push({
        id: edges.length,
        from,
        to,
        distance,
        geometry,
        routeId: route.routeId ?? route.route_id ?? null,
        bidirectional,
        routeName: route.routeName,
      });

      if (bidirectional) {
        edges.push({
          id: edges.length,
          from: to,
          to: from,
          distance,
          geometry: [{ latitude: b.p.latitude, longitude: b.p.longitude }, { latitude: a.p.latitude, longitude: a.p.longitude }],
          routeId: route.routeId ?? route.route_id ?? null,
          bidirectional: true,
          routeName: route.routeName,
        });
      }
    }
  }

  return { nodes, edges };
}

/**
 * Rebuild adjacency map from edge list.
 */
function rebuildAdj(nodes, edges) {
  const adj = new Map();
  for (const node of nodes) adj.set(node.id, []);
  for (const edge of edges) {
    if (!adj.has(edge.from)) adj.set(edge.from, []);
    adj.get(edge.from).push(edge);
  }
  return adj;
}

/**
 * Dijkstra shortest path on the walking graph.
 */
function dijkstra(nodes, edges, sourceId, destId) {
  const adj = rebuildAdj(nodes, edges);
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

  // reconstruct path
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

  // Build full geometry by concatenating edge geometries, deduplicating shared endpoints
  const fullGeometry = [];
  let lastPoint = null;
  for (const e of pathEdges) {
    const a = nodes[e.from], b = nodes[e.to];
    if (fullGeometry.length === 0) fullGeometry.push({ latitude: a.lat, longitude: a.lng });
    // Add all points from the edge geometry, avoiding duplicate at the start
    for (const pt of e.geometry) {
      if (lastPoint === null || lastPoint.latitude !== pt.latitude || lastPoint.longitude !== pt.longitude) {
        fullGeometry.push(pt);
      }
      lastPoint = { latitude: pt.latitude, longitude: pt.longitude };
    }
  }

  return {
    nodes: pathNodes,
    edges: pathEdges,
    distance: dist.get(destId),
    geometry: fullGeometry,
  };
}

/**
 * Project a GPS position onto the nearest graph edge.
 */
function projectPointToGraph(nodes, edges, lat, lng) {
  let best = null;
  for (const e of edges) {
    const a = nodes[e.from], b = nodes[e.to];
    if (!a || !b) continue;

    const dLat = b.lat - a.lat, dLng = b.lng - a.lng;
    const len2 = dLat * dLat + dLng * dLng;
    let t = 0;
    if (len2 > 0) {
      t = ((lat - a.lat) * dLat + (lng - a.lng) * dLng) / len2;
      t = Math.max(0, Math.min(1, t));
    }
    const projLat = a.lat + t * dLat;
    const projLng = a.lng + t * dLng;
    const d = haversine({ lat: projLat, lng: projLng }, { lat, lng });

    if (!best || d < best.distance) {
      best = { edge: e, t, projLat, projLng, distance: d };
    }
  }
  return best;
}

module.exports = { buildWalkingGraph, rebuildAdj, dijkstra, projectPointToGraph, NODE_MERGE_M };