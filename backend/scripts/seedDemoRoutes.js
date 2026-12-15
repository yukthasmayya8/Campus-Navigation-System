/**
 * Demo seed (local DB only): buildings A-E + entrances, route A-B-C-D, D-E, A-B stairs-free, isolated F.
 * Run: node scripts/seedDemoRoutes.js
 */
require('dotenv').config();
const { withTransaction, close } = require('../src/db');

const M = 1 / 111320;
const P = (lat, lng) => ({ latitude: lat, longitude: lng });
const base = { lat: 13.2543, lng: 74.7843 };

function interp(a, b, steps = 12) {
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    out.push({ latitude: a.latitude + t * (b.latitude - a.latitude), longitude: a.longitude + t * (b.longitude - a.longitude) });
  }
  return out;
}

async function getAdmin(client) {
  const { rows } = await client.query(SELECT u.user_id FROM users u JOIN roles r USING(role_id) WHERE r.role_name='super_admin' ORDER BY u.user_id LIMIT 1);
  if (!rows[0]) throw new Error('No super admin found. Run npm run seed:superadmin first.');
  return rows[0].user_id;
}

async function upsertLocation(client, name, lat, lng, description) {
  const ex = await client.query('SELECT location_id FROM locations WHERE lower(name)=lower() LIMIT 1', [name]);
  if (ex.rows[0]) {
    await client.query('UPDATE locations SET latitude=, longitude=, description=, status=\'active\', deleted_at=NULL, deleted_by=NULL WHERE location_id=', [ex.rows[0].location_id, lat, lng, description]);
    return ex.rows[0].location_id;
  }
  const { rows } = await client.query(INSERT INTO locations (name, description, latitude, longitude, status) VALUES (,,,,'active') RETURNING location_id, [name, description, lat, lng]);
  return rows[0].location_id;
}

async function replaceRoute(client, adminId, { name, sourceId, destId, directionality='bidirectional', hasStairs=null, isCovered=null, points, waypoints=[] }) {
  const ex = await client.query('SELECT route_id FROM routes WHERE lower(route_name)=lower() LIMIT 1', [name]);
  let routeId;
  if (ex.rows[0]) {
    routeId = ex.rows[0].route_id;
    await client.query(UPDATE routes SET source_location_id=,destination_location_id=,route_name=,directionality=,has_stairs=,is_covered=,status='active',deleted_at=NULL,deleted_by=NULL,version_number=version_number+1,updated_at=now() WHERE route_id=,
      [name, sourceId, destId, directionality, hasStairs, isCovered, routeId]);
    await client.query('DELETE FROM route_points WHERE route_id=', [routeId]);
    await client.query('DELETE FROM route_waypoints WHERE route_id=', [routeId]);
  } else {
    const ins = await client.query(INSERT INTO routes (source_location_id,destination_location_id,route_name,directionality,has_stairs,is_covered,status,created_by) VALUES (,,,,,,'active',) RETURNING route_id,
      [sourceId, destId, name, directionality, hasStairs, isCovered, adminId]);
    routeId = ins.rows[0].route_id;
  }
  for (let i=0;i<points.length;i++) {
    const p = points[i];
    await client.query(INSERT INTO route_points (route_id, sequence_number, latitude, longitude, accuracy, recorded_at) VALUES (,,,,, now() + ( * interval '1 second')),
      [routeId, i+1, p.latitude, p.longitude, 5]);
  }
  for (let i=0;i<waypoints.length;i++) {
    await client.query(INSERT INTO route_waypoints (route_id, location_id, sequence_number) VALUES (,,), [routeId, waypoints[i], i+1]);
  }
  return routeId;
}

(async () => {
  await withTransaction(async (client) => {
    const adminId = await getAdmin(client);
    const A = await upsertLocation(client, 'Building A', base.lat, base.lng, 'Demo building A');
    const B = await upsertLocation(client, 'Building B', base.lat + 80*M, base.lng + 40*M, 'Demo building B');
    const C = await upsertLocation(client, 'Building C', base.lat + 160*M, base.lng + 90*M, 'Demo building C');
    const D = await upsertLocation(client, 'Building D', base.lat + 240*M, base.lng + 140*M, 'Demo building D');
    const E = await upsertLocation(client, 'Building E', base.lat + 320*M, base.lng + 190*M, 'Demo building E');
    const F = await upsertLocation(client, 'Building F (Isolated)', base.lat - 120*M, base.lng - 120*M, 'Isolated building with no routes');

    const pA = P(base.lat, base.lng);
    const pB = P(base.lat + 80*M, base.lng + 40*M);
    const pC = P(base.lat + 160*M, base.lng + 90*M);
    const pD = P(base.lat + 240*M, base.lng + 140*M);
    const pE = P(base.lat + 320*M, base.lng + 190*M);

    const routeABCD = [...interp(pA,pB,12), ...interp(pB,pC,12).slice(1), ...interp(pC,pD,12).slice(1)];
    await replaceRoute(client, adminId, { name:'A-B-C-D Main Walk', sourceId:A, destId:D, directionality:'bidirectional', hasStairs:false, isCovered:false, points: routeABCD, waypoints:[B,C] });

    const routeDE = interp(pD,pE,15);
    await replaceRoute(client, adminId, { name:'D-E Connector', sourceId:D, destId:E, directionality:'bidirectional', hasStairs:false, isCovered:false, points: routeDE, waypoints:[] });

    // Alternative A-B stairs-free
    const pB2 = P(base.lat + 75*M, base.lng + 55*M);
    const routeABAlt = [...interp(pA,pB2,10), ...interp(pB2,pB,8).slice(1)];
    await replaceRoute(client, adminId, { name:'A-B Accessible Path', sourceId:A, destId:B, directionality:'bidirectional', hasStairs:false, isCovered:true, points: routeABAlt, waypoints:[] });

    console.log('Seeded demo routes. IDs:', {A,B,C,D,E,F});
  });
  await close();
})().catch(async (e) => { console.error(e); try { await close(); } catch {} process.exit(1); });
