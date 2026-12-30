const config = require('../config');
const { query, withTransaction } = require('../db');
const { badRequest, notFound, conflict, versionConflict } = require('../utils/errors');
const { reverseRoute, compareRoutes, diffSnapshots, haversine } = require('../utils/geo');
const { buildWalkingGraph, dijkstra } = require('../services/walkingGraph');
const { writeAudit, writeRouteVersion } = require('./audit');

const RCOLS = `route_id, source_location_id, destination_location_id, route_name, directionality,
  has_stairs, has_ramp, is_covered, notes, status, version_number, created_by, created_at, updated_at,
  deleted_at, deleted_by, deleted_from_status, approved_by, approved_at`;

const mapPoint = (p) => ({ sequenceNumber: p.sequence_number, latitude: p.latitude, longitude: p.longitude, accuracy: p.accuracy, recordedAt: p.recorded_at });
const mapWaypoint = (w) => ({ sequenceNumber: w.sequence_number, locationId: w.location_id, name: w.name, latitude: w.latitude, longitude: w.longitude, isActive: w.status === 'active' });
const mapRoute = (r) => ({
  routeId: r.route_id, sourceLocationId: r.source_location_id, destinationLocationId: r.destination_location_id,
  routeName: r.route_name, directionality: r.directionality,
  hasStairs: r.has_stairs, hasRamp: r.has_ramp, isCovered: r.is_covered,
  notes: r.notes, status: r.status, versionNumber: r.version_number, createdBy: r.created_by,
  createdAt: r.created_at, updatedAt: r.updated_at, reversed: false,
  deletedAt: r.deleted_at, deletedBy: r.deleted_by, approvedBy: r.approved_by, approvedAt: r.approved_at,
  distanceMeters: r.distance_m == null ? null : Math.round(r.distance_m),
});

async function loadChildren(db, routeIds) {
  if (!routeIds.length) return { points: new Map(), waypoints: new Map() };
  const [p, w] = await Promise.all([
    db.query(`SELECT route_id, sequence_number, latitude, longitude, accuracy, recorded_at FROM route_points
               WHERE route_id = ANY($1::bigint[]) ORDER BY route_id, sequence_number`, [routeIds]),
    db.query(`SELECT rw.route_id, rw.sequence_number, rw.location_id, l.name, l.latitude, l.longitude, l.status FROM route_waypoints rw
                JOIN locations l ON l.location_id = rw.location_id
               WHERE rw.route_id = ANY($1::bigint[]) ORDER BY rw.route_id, rw.sequence_number`, [routeIds]),
  ]);
  const points = new Map(); const waypoints = new Map();
  routeIds.forEach((id) => { points.set(id, []); waypoints.set(id, []); });
  p.rows.forEach((r) => points.get(r.route_id).push(mapPoint(r)));
  w.rows.forEach((r) => waypoints.get(r.route_id).push(mapWaypoint(r)));
  return { points, waypoints };
}

async function hydrate(db, rows) {
  const { points, waypoints } = await loadChildren(db, rows.map((r) => r.route_id));
  return rows.map((r) => ({ ...mapRoute(r), points: points.get(r.route_id), waypoints: waypoints.get(r.route_id) }));
}

async function alternatives(fromId, toId, prefs = {}) {
  if (fromId === toId) throw badRequest('Start and destination must be different');
  const { rows } = await query(
    `SELECT ${RCOLS.split(',').map((c) => 'r.' + c.trim()).join(', ')},
       (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = r.route_id) AS distance_m
       FROM routes r
       JOIN locations s ON s.location_id = r.source_location_id
       JOIN locations d ON d.location_id = r.destination_location_id
      WHERE r.status='active' AND r.deleted_at IS NULL AND s.status='active' AND d.status='active'
        AND s.deleted_at IS NULL AND d.deleted_at IS NULL
        AND ((r.source_location_id=$1 AND r.destination_location_id=$2)
          OR (r.source_location_id=$2 AND r.destination_location_id=$1 AND r.directionality='bidirectional'))`, [fromId, toId]);
  const full = await hydrate({ query }, rows);
  return full.map((r) => (r.sourceLocationId === fromId ? r : reverseRoute(r))).sort((a,b) => compareRoutes(a,b,prefs));
}

async function publishedForOffline() {
  const { rows } = await query(
    `SELECT ${RCOLS.split(',').map((c) => 'r.' + c.trim()).join(', ')},
       (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = r.route_id) AS distance_m
       FROM routes r
       JOIN locations s ON s.location_id = r.source_location_id
       JOIN locations d ON d.location_id = r.destination_location_id
      WHERE r.status='active' AND r.deleted_at IS NULL AND s.status='active' AND d.status='active'
        AND s.deleted_at IS NULL AND d.deleted_at IS NULL ORDER BY r.route_id`);
  return hydrate({ query }, rows);
}

async function listAdmin({ status, sourceLocationId, destinationLocationId, limit, offset }) {
  const params = []; const where = ['deleted_at IS NULL'];
  if (status) { params.push(status); where.push(`status=$${params.length}`); }
  if (sourceLocationId) { params.push(sourceLocationId); where.push(`source_location_id=$${params.length}`); }
  if (destinationLocationId) { params.push(destinationLocationId); where.push(`destination_location_id=$${params.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  params.push(limit, offset);
  const [{ rows }, { rows: c }] = await Promise.all([
    query(`SELECT ${RCOLS},
             (SELECT count(*) FROM route_points p WHERE p.route_id = routes.route_id) AS point_count,
             (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = routes.route_id) AS distance_m
             FROM routes ${w} ORDER BY route_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params),
    query(`SELECT count(*) AS n FROM routes ${w}`, params.slice(0, -2)),
  ]);
  return { total: c[0].n, limit, offset, items: rows.map((r) => ({ ...mapRoute(r), pointCount: r.point_count })) };
}
async function getAdmin(id, db = { query }) {
  const { rows } = await db.query(
    `SELECT ${RCOLS},
       (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = routes.route_id) AS distance_m
       FROM routes WHERE route_id=$1`, [id]);
  if (!rows[0]) throw notFound('Route');
  return (await hydrate(db, rows))[0];
}

async function assertLocationsActive(c, ids, label) {
  const unique = [...new Set(ids)];
  const { rows } = await c.query(`SELECT location_id, status, deleted_at FROM locations WHERE location_id = ANY($1::bigint[])`, [unique]);
  const found = new Map(rows.map((r) => [r.location_id, r]));
  const missing = unique.filter((i) => !found.has(i));
  const inactive = unique.filter((i) => found.get(i)?.status === 'inactive' || found.get(i)?.deleted_at);
  if (missing.length) throw badRequest(`${label}: location(s) not registered`, { locationIds: missing });
  if (inactive.length) throw badRequest(`${label}: location(s) are inactive and cannot be used`, { locationIds: inactive });
}

async function insertPoints(c, routeId, points, startSeq = 1, ignoreDup = false) {
  if (!points.length) return 0;
  const seq = points.map((p, i) => p.sequenceNumber ?? startSeq + i);
  const { rowCount } = await c.query(
    `INSERT INTO route_points (route_id, sequence_number, latitude, longitude, accuracy, recorded_at)
     SELECT $1, * FROM unnest($2::int[], $3::float8[], $4::float8[], $5::float8[], $6::timestamptz[])
     ${ignoreDup ? 'ON CONFLICT (route_id, sequence_number) DO NOTHING' : ''}`,
    [routeId, seq, points.map((p) => p.latitude), points.map((p) => p.longitude),
     points.map((p) => p.accuracy ?? null), points.map((p) => p.recordedAt ?? null)]);
  return rowCount;
}
async function replacePoints(c, routeId, points) {
  await c.query('DELETE FROM route_points WHERE route_id=$1', [routeId]);
  await insertPoints(c, routeId, points.map((p) => ({ ...p, sequenceNumber: undefined })));
}
async function replaceWaypoints(c, routeId, ids) {
  await c.query('DELETE FROM route_waypoints WHERE route_id=$1', [routeId]);
  if (!ids.length) return;
  await c.query(
    `INSERT INTO route_waypoints (route_id, location_id, sequence_number)
     SELECT $1, loc, ord FROM unnest($2::bigint[]) WITH ORDINALITY AS t(loc, ord)`, [routeId, ids]);
}
async function snapshot(c, routeId) {
  const r = await getAdmin(routeId, c);
  return {
    routeId: r.routeId, sourceLocationId: r.sourceLocationId, destinationLocationId: r.destinationLocationId,
    routeName: r.routeName, directionality: r.directionality, hasStairs: r.hasStairs, hasRamp: r.hasRamp,
    isCovered: r.isCovered, notes: r.notes, status: r.status,
    points: r.points, waypoints: r.waypoints.map((w) => ({ sequenceNumber: w.sequenceNumber, locationId: w.locationId })),
  };
}
async function lockAndCheck(c, id, expected) {
  const { rows } = await c.query(`SELECT ${RCOLS} FROM routes WHERE route_id=$1 FOR UPDATE`, [id]);
  if (!rows[0]) throw notFound('Route');
  if (rows[0].version_number !== expected) throw versionConflict('Route', expected, mapRoute(rows[0]));
  return rows[0];
}
const pointCount = async (c, id) => Number((await c.query('SELECT count(*) AS n FROM route_points WHERE route_id=$1', [id])).rows[0].n);

async function finishVersioned(c, user, id, before, action, description) {
  const snap = await snapshot(c, id);
  const { rows } = await c.query('SELECT version_number FROM routes WHERE route_id=$1', [id]);
  await writeRouteVersion(c, snap, rows[0].version_number, user.id, description);
  await writeAudit(c, { userId: user.id, action, entityType: 'route', entityId: id, previous: before, next: snap });
  return getAdmin(id, c);
}
const bump = (c, id) => c.query('UPDATE routes SET version_number = version_number + 1, updated_at = now() WHERE route_id=$1', [id]);

async function createDraft(user, d) {
  return withTransaction(async (c) => {
    await assertLocationsActive(c, [d.sourceLocationId, d.destinationLocationId], 'Route endpoints');
    if (d.waypointLocationIds.length) await assertLocationsActive(c, d.waypointLocationIds, 'Waypoints');
    const { rows } = await c.query(
      `INSERT INTO routes (source_location_id, destination_location_id, route_name, directionality, has_stairs, has_ramp, is_covered, notes, status, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'draft',$9) RETURNING route_id`,
      [d.sourceLocationId, d.destinationLocationId, d.routeName, d.directionality, d.hasStairs, d.hasRamp, d.isCovered, d.notes ?? null, user.id]);
    const id = rows[0].route_id;
    await replacePoints(c, id, d.points);
    await replaceWaypoints(c, id, d.waypointLocationIds);
    return finishVersioned(c, user, id, null, 'route.create_draft', 'Draft created');
  });
}

async function appendPoints(user, id, points) {
  return withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT status FROM routes WHERE route_id=$1 FOR UPDATE`, [id]);
    if (!rows[0]) throw notFound('Route');
    if (rows[0].status !== 'draft') throw conflict('Points can only be added to a draft route', undefined, 'NOT_A_DRAFT');
    const { rows: m } = await c.query('SELECT coalesce(max(sequence_number),0) AS m, count(*) AS n FROM route_points WHERE route_id=$1', [id]);
    const existing = Number(m[0].n);
    const nextSequence = Number(m[0].m);
    if (existing + points.length > config.limits.maxPointsPerRoute)
      throw badRequest(`A route can hold at most ${config.limits.maxPointsPerRoute} points`);
    const inserted = await insertPoints(c, id, points, nextSequence + 1, true);
    return { routeId: id, received: points.length, inserted, totalPoints: existing + inserted };
  });
}

async function update(user, id, d) {
  return withTransaction(async (c) => {
    const before = await lockAndCheck(c, id, d.expectedVersion);
    const beforeSnap = await snapshot(c, id);
    const src = d.sourceLocationId ?? before.source_location_id;
    const dst = d.destinationLocationId ?? before.destination_location_id;
    if (src === dst) throw badRequest('Source and destination must differ');
    if (src !== before.source_location_id || dst !== before.destination_location_id)
      await assertLocationsActive(c, [src, dst], 'Route endpoints');
    if (d.waypointLocationIds) await assertLocationsActive(c, d.waypointLocationIds, 'Waypoints');
    const n = d.points ? d.points.length : await pointCount(c, id);
    if (before.status !== 'draft' && n < 2) throw badRequest('A published route needs at least 2 recorded points');

    await c.query(
      `UPDATE routes SET source_location_id=$2, destination_location_id=$3, route_name=$4, directionality=$5,
              has_stairs=$6, has_ramp=$7, is_covered=$8, notes=$9 WHERE route_id=$1`,
      [id, src, dst, d.routeName ?? before.route_name, d.directionality ?? before.directionality,
       d.hasStairs !== undefined ? d.hasStairs : before.has_stairs,
       d.hasRamp !== undefined ? d.hasRamp : before.has_ramp,
       d.isCovered !== undefined ? d.isCovered : before.is_covered,
       d.notes !== undefined ? d.notes : before.notes]);
    if (d.points) await replacePoints(c, id, d.points);
    if (d.waypointLocationIds) await replaceWaypoints(c, id, d.waypointLocationIds);
    await bump(c, id);
    return finishVersioned(c, user, id, beforeSnap, 'route.update', 'Route edited');
  });
}

const TRANSITIONS = {
  publish:    { from: 'draft',    to: 'active',   action: 'route.publish',    text: 'Draft published' },
  deactivate: { from: 'active',   to: 'inactive', action: 'route.deactivate', text: 'Route deactivated' },
  reactivate: { from: 'inactive', to: 'active',  action: 'route.reactivate', text: 'Route reactivated' },
};

/**
 * A GPS gap is an interruption in the recording longer than `gpsGapAfterMs`.
 * Straight lines are never drawn across a gap, so publishing one is a
 * data-quality decision the administrator has to acknowledge explicitly.
 */
async function unacknowledgedGaps(client, id) {
  const { rows } = await client.query(
    `SELECT sequence_number, recorded_at FROM route_points
      WHERE route_id=$1 ORDER BY sequence_number`, [id]);
  const gaps = [];
  for (let i = 1; i < rows.length; i++) {
    const before = rows[i - 1].recorded_at ? new Date(rows[i - 1].recorded_at).getTime() : null;
    const after = rows[i].recorded_at ? new Date(rows[i].recorded_at).getTime() : null;
    if (before == null || after == null) continue;
    const delta = after - before;
    if (delta > config.gpsGapAfterMs) {
      gaps.push({ afterSequence: rows[i - 1].sequence_number, gapSeconds: Math.round(delta / 1000) });
    }
  }
  return gaps;
}

async function changeStatus(user, id, expected, kind, options = {}) {
  const t = TRANSITIONS[kind];
  return withTransaction(async (c) => {
    const before = await lockAndCheck(c, id, expected);
    if (before.status !== t.from) throw conflict(`Only a ${t.from} route can be ${kind === 'publish' ? 'published' : kind + 'd'} (currently ${before.status})`, undefined, 'INVALID_STATE');
    if (t.to === 'active') {
      if ((await pointCount(c, id)) < 2) throw badRequest('Record at least 2 GPS points before publishing');
      await assertLocationsActive(c, [before.source_location_id, before.destination_location_id], 'Route endpoints');
      if (kind === 'publish') {
        const w = await c.query('SELECT location_id FROM route_waypoints WHERE route_id=$1', [id]);
        if (w.rows.length) await assertLocationsActive(c, w.rows.map((x) => x.location_id), 'Waypoints');
        const gaps = await unacknowledgedGaps(c, id);
        if (gaps.length && !options.acknowledgeGaps) {
          throw conflict(
            `${gaps.length} GPS gap${gaps.length === 1 ? '' : 's'} detected. Review the recording and acknowledge before publishing.`,
            { gaps }, 'GPS_GAPS_UNACKNOWLEDGED');
        }
      }
    }
    const beforeSnap = await snapshot(c, id);
    await c.query(
      `UPDATE routes SET status=$2,
              approved_by = CASE WHEN $2='active' AND $3='publish' THEN $4 ELSE approved_by END,
              approved_at = CASE WHEN $2='active' AND $3='publish' THEN now() ELSE approved_at END
        WHERE route_id=$1`, [id, t.to, kind, user.id]);
    await bump(c, id);
    return finishVersioned(c, user, id, beforeSnap, t.action, t.text);
  });
}

async function discardDraft(user, id) {
  return withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT status FROM routes WHERE route_id=$1 FOR UPDATE`, [id]);
    if (!rows[0]) throw notFound('Route');
    if (rows[0].status !== 'draft') throw conflict('Only drafts can be discarded; deactivate published routes instead', undefined, 'NOT_A_DRAFT');
    const snap = await snapshot(c, id);
    await c.query('DELETE FROM routes WHERE route_id=$1', [id]);
    await writeAudit(c, { userId: user.id, action: 'route.discard_draft', entityType: 'route', entityId: id, previous: snap });
    return { routeId: id, discarded: true };
  });
}

/* ---------- soft delete / trash / approval ---------- */
async function softDelete(user, id, expected) {
  return withTransaction(async (c) => {
    const before = await lockAndCheck(c, id, expected);
    if (before.deleted_at) throw conflict('Route is already in the trash', undefined, 'ALREADY_DELETED');
    const beforeSnap = await snapshot(c, id);
    await c.query(
      `UPDATE routes SET status='inactive', deleted_at=now(), deleted_by=$2, deleted_from_status=$3 WHERE route_id=$1`,
      [id, user.id, before.status]);
    await bump(c, id);
    return finishVersioned(c, user, id, beforeSnap, 'route.delete', 'Route moved to trash');
  });
}

async function listTrash() {
  const { rows } = await query(
    `SELECT ${RCOLS},
       (SELECT count(*) FROM route_points p WHERE p.route_id = routes.route_id) AS point_count,
       (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = routes.route_id) AS distance_m
       FROM routes WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`);
  const days = Math.max(1, Number(config.trashRetentionDays) || 30);
  return rows.map((r) => ({ ...mapRoute(r), pointCount: r.point_count, expiresAt: r.deleted_at ? new Date(new Date(r.deleted_at).getTime() + days * 86400000).toISOString() : null }));
}

async function restoreDeleted(user, id) {
  return withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT ${RCOLS} FROM routes WHERE route_id=$1 FOR UPDATE`, [id]);
    const before = rows[0];
    if (!before) throw notFound('Route');
    if (!before.deleted_at) throw conflict('Route is not in the trash', undefined, 'NOT_DELETED');
    const restoreStatus = ['active', 'inactive', 'draft'].includes(before.deleted_from_status) ? before.deleted_from_status : 'draft';
    const beforeSnap = await snapshot(c, id);
    await c.query(
      `UPDATE routes SET status=$2, deleted_at=NULL, deleted_by=NULL, deleted_from_status=NULL WHERE route_id=$1`,
      [id, restoreStatus]);
    await bump(c, id);
    return finishVersioned(c, user, id, beforeSnap, 'route.restore_deleted', 'Route restored from trash');
  });
}

/** Permanent removal is Super Admin only (enforced at the route). */
async function purgeDeleted(user, id) {
  return withTransaction(async (c) => {
    const { rows } = await c.query(`SELECT ${RCOLS} FROM routes WHERE route_id=$1 FOR UPDATE`, [id]);
    const before = rows[0];
    if (!before) throw notFound('Route');
    if (!before.deleted_at) throw conflict('Move the route to the trash before deleting it permanently', undefined, 'NOT_DELETED');
    const snap = await snapshot(c, id);
    await c.query('DELETE FROM routes WHERE route_id=$1', [id]);
    await writeAudit(c, { userId: user.id, action: 'route.purge', entityType: 'route', entityId: id, previous: snap });
    return { routeId: id, purged: true };
  });
}

/** Super Admin approval is an explicit publish action; the route stays a draft until approved. */
async function approve(user, id, expected, options = {}) {
  return changeStatus(user, id, expected, 'publish', options);
}

async function restore(user, id, versionNumber, expected) {
  return withTransaction(async (c) => {
    await lockAndCheck(c, id, expected);
    const { rows } = await c.query('SELECT snapshot_data FROM route_versions WHERE route_id=$1 AND version_number=$2', [id, versionNumber]);
    if (!rows[0]) throw notFound(`Version ${versionNumber} of this route`);
    const s = rows[0].snapshot_data;
    if (s.status !== 'draft' && (s.points || []).length < 2) throw badRequest('That snapshot has fewer than 2 points and cannot be restored as a published route');
    const beforeSnap = await snapshot(c, id);
    await c.query(
      `UPDATE routes SET source_location_id=$2, destination_location_id=$3, route_name=$4, directionality=$5,
              has_stairs=$6, has_ramp=$7, is_covered=$8, notes=$9, status=$10 WHERE route_id=$1`,
      [id, s.sourceLocationId, s.destinationLocationId, s.routeName, s.directionality, s.hasStairs ?? null, s.hasRamp ?? null, s.isCovered ?? null, s.notes ?? null, s.status]);
    await replacePoints(c, id, s.points || []);
    await replaceWaypoints(c, id, (s.waypoints || []).map((w) => w.locationId));
    await bump(c, id);
    return finishVersioned(c, user, id, beforeSnap, 'route.restore', `Restored from version ${versionNumber}`);
  });
}

async function history(id, limit, offset) {
  const ex = await query('SELECT 1 FROM routes WHERE route_id=$1', [id]);
  if (!ex.rows[0]) throw notFound('Route');
  const [{ rows }, { rows: c }] = await Promise.all([
    query(`SELECT v.version_number, v.modified_at, v.change_description, v.modified_by, u.name AS modified_by_name
             FROM route_versions v LEFT JOIN users u ON u.user_id = v.modified_by
            WHERE v.route_id=$1 ORDER BY v.version_number DESC LIMIT $2 OFFSET $3`, [id, limit, offset]),
    query('SELECT count(*) AS n FROM route_versions WHERE route_id=$1', [id]),
  ]);
  return { total: c[0].n, limit, offset, items: rows.map((r) => ({ versionNumber: r.version_number, modifiedAt: r.modified_at,
    changeDescription: r.change_description, modifiedBy: r.modified_by, modifiedByName: r.modified_by_name })) };
}
async function getVersion(id, n) {
  const { rows } = await query('SELECT version_number, snapshot_data, modified_at, change_description FROM route_versions WHERE route_id=$1 AND version_number=$2', [id, n]);
  if (!rows[0]) throw notFound(`Version ${n}`);
  return { versionNumber: rows[0].version_number, modifiedAt: rows[0].modified_at, changeDescription: rows[0].change_description, snapshot: rows[0].snapshot_data };
}
async function compare(id, a, b) {
  if (a === b) throw badRequest('Choose two different versions to compare');
  const [va, vb] = await Promise.all([getVersion(id, a), getVersion(id, b)]);
  return { from: a, to: b, changes: diffSnapshots(va.snapshot, vb.snapshot) };
}

/**
 * Build a walking graph from all published routes.
 * Used by the frontend and by graph-based route calculation.
 */
async function buildWalkingGraphFromPublished() {
  const { rows } = await query(
    `SELECT ${RCOLS.split(',').map((c) => 'r.' + c.trim()).join(', ')},
       s.latitude AS source_lat, s.longitude AS source_lng,
       d.latitude AS dest_lat, d.longitude AS dest_lng,
       (SELECT ST_Length(ST_MakeLine(p.geom::geometry ORDER BY p.sequence_number)::geography) FROM route_points p WHERE p.route_id = r.route_id) AS distance_m
      FROM routes r
      JOIN locations s ON s.location_id = r.source_location_id
      JOIN locations d ON d.location_id = r.destination_location_id
     WHERE r.status='active' AND r.deleted_at IS NULL AND s.status='active' AND d.status='active'
       AND s.deleted_at IS NULL AND d.deleted_at IS NULL ORDER BY r.route_id`
  );
  const published = await hydrate({ query }, rows);
  const routesForGraph = published.map((r) => {
    const row = rows.find((x) => x.route_id === r.routeId) || {};
    return {
      routeId: r.routeId,
      directionality: r.directionality,
      points: r.points,
      waypoints: r.waypoints,
      sourceLocation: { locationId: r.sourceLocationId, latitude: row.source_lat, longitude: row.source_lng },
      destinationLocation: { locationId: r.destinationLocationId, latitude: row.dest_lat, longitude: row.dest_lng },
    };
  });
  return buildWalkingGraph(routesForGraph);
}

/**
 * Calculate graph route(s) from source to destination using the walking graph.
 * Returns up to 2 distinct routes when possible (e.g. circular campus paths).
 */
async function calculateGraphRoutes(fromId, toId, maxRoutes = 2) {
  const graph = await buildWalkingGraphFromPublished();
  if (!graph || graph.nodes.length === 0 || graph.edges.length === 0) return [];

  const { rows: locRows } = await query(
    `SELECT location_id, name, latitude, longitude, geom FROM locations
      WHERE location_id = ANY($1::bigint[]) AND status='active' AND deleted_at IS NULL`,
    [[fromId, toId]]
  );
  const locationMap = {};
  for (const loc of locRows) {
    locationMap[loc.location_id] = { id: loc.location_id, name: loc.name, lat: loc.latitude, lng: loc.longitude };
  }

  const nodeForLocation = (locId, loc) => {
    const exact = graph.nodes.find((n) => Number(n.locationId) === Number(locId));
    if (exact) return { node: exact.id, distance: 0 };
    let bestNode = null; let bestDist = Infinity;
    for (const node of graph.nodes) {
      const d = haversine({ lat: node.lat, lng: node.lng }, { lat: loc.lat, lng: loc.lng });
      if (d < bestDist) { bestDist = d; bestNode = node.id; }
    }
    return { node: bestNode, distance: bestDist };
  };

  const locationToNode = {};
  for (const [locId, loc] of Object.entries(locationMap)) locationToNode[locId] = { ...nodeForLocation(locId, loc), loc };
  if (!locationToNode[fromId] || !locationToNode[toId]) return [];
  if (locationToNode[fromId].node === null || locationToNode[toId].node === null) return [];
  if (locationToNode[fromId].distance > config.graphMaxSnapM || locationToNode[toId].distance > config.graphMaxSnapM) return [];

  const sourceNode = locationToNode[fromId].node;
  const destNode = locationToNode[toId].node;
  if (sourceNode === destNode) return [];

  const results = [];
  const seen = new Set();
  const edgeKey = (e) => `${e.from}->${e.to}:${e.routeId ?? ''}`;
  const pathSig = (res) => res.edges.map(edgeKey).join('|');

  const buildOut = async (result) => {
    const pathGeometry = result.geometry.length > 0 ? result.geometry : null;
    const routeIds = [...new Set(result.edges.map((edge) => edge.routeId).filter((routeId) => routeId != null))];
    let waypoints = [];
    if (routeIds.length && pathGeometry?.length) {
      const { rows } = await query(
        `SELECT DISTINCT rw.location_id, l.name, l.latitude, l.longitude
           FROM route_waypoints rw JOIN locations l ON l.location_id=rw.location_id
          WHERE rw.route_id=ANY($1::bigint[]) AND l.status='active' AND l.deleted_at IS NULL`,
        [routeIds]);
      waypoints = rows.map((row) => {
        let nearestIndex = -1; let nearestDistance = Infinity;
        pathGeometry.forEach((point, index) => {
          const distance = haversine({ lat: point.latitude, lng: point.longitude }, { lat: row.latitude, lng: row.longitude });
          if (distance < nearestDistance) { nearestDistance = distance; nearestIndex = index; }
        });
        return nearestDistance <= config.graphMaxSnapM ? { locationId: row.location_id, name: row.name, index: nearestIndex } : null;
      }).filter(Boolean).sort((a, b) => a.index - b.index)
        .map(({ locationId, name }, index) => ({ locationId, name, sequenceNumber: index + 1 }));
    }
    return {
      nodes: result.nodes,
      edges: result.edges,
      distance: result.distance,
      geometry: pathGeometry,
      waypoints,
      sourceEntrance: { latitude: graph.nodes[sourceNode].lat, longitude: graph.nodes[sourceNode].lng },
      destinationEntrance: { latitude: graph.nodes[destNode].lat, longitude: graph.nodes[destNode].lng },
      sourceDistanceMeters: Math.round(locationToNode[fromId].distance),
      destinationDistanceMeters: Math.round(locationToNode[toId].distance),
      sourceLocationId: fromId,
      destinationLocationId: toId,
      sourceName: locationMap[fromId] ? locationMap[fromId].name : '',
      destName: locationMap[toId] ? locationMap[toId].name : '',
      routeNote: result.note || '',
    };
  };

  const first = dijkstra(graph.nodes, graph.edges, sourceNode, destNode);
  if (!first) return [];
  results.push(first); seen.add(pathSig(first));

  // Alternatives: try removing each edge from the shortest path and also penalizing path edges.
  // This surfaces the other side of a circular campus when it exists.
  if (maxRoutes > 1) {
    const candidates = [];
    const tryAdd = (alt) => {
      if (!alt) return;
      const sig = pathSig(alt);
      if (seen.has(sig) || candidates.some((c) => c.sig === sig)) return;
      const overlap = alt.edges.filter((e) => first.edges.some((f) => f.from === e.from && f.to === e.to)).length;
      const overlapRatio = overlap / Math.max(1, Math.min(alt.edges.length, first.edges.length));
      // also check geometric difference
      const aPts = alt.geometry || [];
      const fPts = first.geometry || [];
      let shared = 0;
      for (const p of aPts) {
        if (fPts.some((q) => Math.abs((p.latitude||0)-(q.latitude||0)) < 0.00005 && Math.abs((p.longitude||0)-(q.longitude||0)) < 0.00005)) shared++;
      }
      const sharedRatio = shared / Math.max(1, aPts.length);
      candidates.push({ alt, sig, overlapRatio, sharedRatio });
    };

    // 1) Remove each edge from shortest path.
    for (let i = 0; i < first.edges.length; i++) {
      const removed = first.edges[i];
      const filtered = graph.edges.filter((e) => !(e.from === removed.from && e.to === removed.to && String(e.routeId ?? '') === String(removed.routeId ?? '') && Math.abs((e.distance||0)-(removed.distance||0)) < 0.01));
      tryAdd(dijkstra(graph.nodes, filtered, sourceNode, destNode));
    }
    // 2) Remove contiguous chunks (helps ring routes).
    const chunk = Math.max(1, Math.floor(first.edges.length / 3));
    for (let i = 0; i < first.edges.length; i += chunk) {
      const removedSet = new Set(first.edges.slice(i, i + chunk).map((e) => `${e.from}->${e.to}:${e.routeId ?? ''}:${e.distance}`));
      const filtered = graph.edges.filter((e) => !removedSet.has(`${e.from}->${e.to}:${e.routeId ?? ''}:${e.distance}`));
      tryAdd(dijkstra(graph.nodes, filtered, sourceNode, destNode));
    }
    // 3) Penalize shortest-path edges heavily (keeps graph connected but prefers other side).
    const penalized = graph.edges.map((e) => {
      const onPath = first.edges.some((f) => f.from === e.from && f.to === e.to);
      return onPath ? { ...e, distance: (e.distance || 0) * 5 + 50 } : e;
    });
    const pen = dijkstra(graph.nodes, penalized, sourceNode, destNode);
    if (pen) {
      // restore real distance from geometry
      let real = 0;
      const g = pen.geometry || [];
      for (let i=1;i<g.length;i++) real += haversine({lat:g[i-1].latitude,lng:g[i-1].longitude},{lat:g[i].latitude,lng:g[i].longitude});
      if (real > 0) pen.distance = real;
      // restore edge distances from original graph
      pen.edges = pen.edges.map((e) => {
        const orig = graph.edges.find((o) => o.from === e.from && o.to === e.to && Math.abs((o.distance||0) - ((e.distance||0)-0)) >= 0) || graph.edges.find((o)=>o.from===e.from&&o.to===e.to);
        return orig ? { ...e, distance: orig.distance, geometry: orig.geometry, routeId: orig.routeId, bidirectional: orig.bidirectional, routeName: orig.routeName } : e;
      });
      // recompute distance from original edges if available
      const edgeSum = pen.edges.reduce((sum,e)=>sum + (Number(e.distance)||0), 0);
      if (edgeSum > 0) pen.distance = edgeSum;
      tryAdd(pen);
    }

    candidates.sort((a,b) => (a.sharedRatio - b.sharedRatio) || (a.overlapRatio - b.overlapRatio) || (a.alt.distance - b.alt.distance));
    for (const c of candidates) {
      if (results.length >= maxRoutes) break;
      if (seen.has(c.sig)) continue;
      // accept only if meaningfully different (real alternate, not same route)
      if (c.sharedRatio > 0.80 || c.overlapRatio > 0.85) continue;
      seen.add(c.sig);
      results.push(c.alt);
    }
  }

  const out = [];
  for (const r of results) out.push(await buildOut(r));
  return out;
}

async function calculateGraphRoute(fromId, toId) {
  const routes = await calculateGraphRoutes(fromId, toId, 1);
  return routes[0] || null;
}

/**
 * Get eligible recorded routes between two locations (existing functionality)
 * plus graph-computed alternatives.
 */

async function listCalculatedPairs(limit = 60) {
  const locRes = await query(`SELECT location_id, name, latitude, longitude FROM locations WHERE status='active' AND deleted_at IS NULL ORDER BY name`);
  const locs = locRes.rows;
  const graph = await buildWalkingGraphFromPublished();
  if (!graph?.nodes?.length) return [];
  const direct = await query(`SELECT source_location_id, destination_location_id, directionality FROM routes WHERE status='active' AND deleted_at IS NULL`);
  const hasDirect = new Set();
  for (const r of direct.rows) {
    const a = Number(r.source_location_id), b = Number(r.destination_location_id);
    hasDirect.add(`${a}-${b}`);
    if (r.directionality === 'bidirectional') hasDirect.add(`${b}-${a}`);
  }
  const nodeForLocation = (loc) => {
    const exact = graph.nodes.find((n) => Number(n.locationId) === Number(loc.location_id));
    if (exact) return { node: exact.id, distance: 0 };
    let bestNode = null; let bestDist = Infinity;
    for (const node of graph.nodes) {
      const d = haversine({ lat: node.lat, lng: node.lng }, { lat: loc.latitude, lng: loc.longitude });
      if (d < bestDist) { bestDist = d; bestNode = node.id; }
    }
    return bestNode != null && bestDist <= config.graphMaxSnapM ? { node: bestNode, distance: bestDist } : null;
  };
  const nodeMap = new Map();
  for (const l of locs) nodeMap.set(Number(l.location_id), nodeForLocation(l));

  const items = [];
  for (let i = 0; i < locs.length; i++) {
    for (let j = i + 1; j < locs.length; j++) {
      const a = locs[i], b = locs[j];
      const aid = Number(a.location_id), bid = Number(b.location_id);
      if (hasDirect.has(`${aid}-${bid}`) && hasDirect.has(`${bid}-${aid}`)) continue;
      const na = nodeMap.get(aid), nb = nodeMap.get(bid);
      if (!na || !nb || na.node === nb.node) continue;
      const result = dijkstra(graph.nodes, graph.edges, na.node, nb.node);
      if (!result) continue;
      items.push({
        fromId: aid, toId: bid,
        fromName: a.name, toName: b.name,
        distanceMeters: Math.round(result.distance || 0),
        hasDirectForward: hasDirect.has(`${aid}-${bid}`),
        hasDirectReverse: hasDirect.has(`${bid}-${aid}`),
        pointsCount: (result.geometry || []).length,
      });
      if (items.length >= limit) return items;
    }
  }
  return items;
}

async function getCalculatedPreview(fromId, toId) {
  const direct = await alternatives(fromId, toId, {});
  const graphRoutes = await calculateGraphRoutes(fromId, toId, 2);
  return {
    fromId, toId,
    directRecordedCount: direct.length,
    directRecorded: direct,
    graphRoutes,
    hasDirectRecorded: direct.length > 0,
  };
}
async function getEligibleRoutes(fromId, toId, prefs = {}) {
  if (fromId === toId) throw badRequest('Start and destination must be different');

  // First, try existing recorded routes
  const existing = await alternatives(fromId, toId, prefs);

  // Then, try graph-based route(s) (can provide 2 circular alternatives).
  const graphRoutes = await calculateGraphRoutes(fromId, toId, 2);
  const graphRoute = graphRoutes[0] || null;

  // Combine: existing routes take priority, graph route(s) as alternatives/fallback.
  if (existing.length > 0) {
    return { items: existing, graphRoute, graphRoutes };
  }

  // No existing routes, return graph route(s) if available
  if (graphRoutes.length > 0) {
    return { items: [], graphRoute, graphRoutes, message: 'No explicitly recorded route, but path(s) exist via the verified walking network.' };
  }

  return { items: [], graphRoutes: [], message: 'No verified route is currently available between these locations.' };
}

module.exports = { publishedForOffline, alternatives, listAdmin, getAdmin, createDraft, appendPoints, update, changeStatus, discardDraft, softDelete, moveToTrash: softDelete, listTrash, restoreDeleted, restoreFromTrash: restoreDeleted, purgeDeleted, approve, restore, history, getVersion, compare, buildWalkingGraphFromPublished, calculateGraphRoute, calculateGraphRoutes, getEligibleRoutes, listCalculatedPairs, getCalculatedPreview };


