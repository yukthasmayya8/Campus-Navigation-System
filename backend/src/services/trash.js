'use strict';

const config = require('../config');
const { withTransaction } = require('../db');

function retentionDays() { return Math.max(1, Number(config.trashRetentionDays) || 30); }

async function purgeExpired() {
  const days = retentionDays();
  return withTransaction(async (c) => {
    const { rowCount: routesPurged } = await c.query(
      `DELETE FROM routes WHERE deleted_at < now() - make_interval(days => $1::int)`,
      [days]);
    const { rows: eligibleLocations } = await c.query(
      `SELECT l.location_id FROM locations l
        WHERE l.deleted_at < now() - make_interval(days => $1::int)
          AND NOT EXISTS (SELECT 1 FROM routes r WHERE r.source_location_id=l.location_id OR r.destination_location_id=l.location_id)
          AND NOT EXISTS (SELECT 1 FROM route_waypoints w WHERE w.location_id=l.location_id)`,
      [days]);
    const locationIds = eligibleLocations.map((row) => row.location_id);
    let locationsPurged = 0;
    if (locationIds.length) {
      await c.query(
        'UPDATE location_suggestions SET approved_location_id=NULL WHERE approved_location_id=ANY($1::bigint[])',
        [locationIds]);
      await c.query('DELETE FROM location_versions WHERE location_id=ANY($1::bigint[])', [locationIds]);
      const { rowCount } = await c.query(
        'DELETE FROM locations WHERE location_id=ANY($1::bigint[]) AND deleted_at < now() - make_interval(days => $2::int)',
        [locationIds, days]);
      locationsPurged = rowCount;
    }
    return { routesPurged, locationsPurged };
  });
}

module.exports = { RETENTION_DAYS: retentionDays(), retentionDays, purgeExpired };
