'use strict';
const { query } = require('../db');
const { badRequest, notFound } = require('../utils/errors');
const { sendMail } = require('./mailer');

function mapRow(r) {
  return {
    reportId: r.report_id,
    clientReportId: r.client_report_id,
    category: r.category,
    description: r.description,
    latitude: r.latitude,
    longitude: r.longitude,
    accuracyM: r.accuracy_m,
    observedAt: r.observed_at,
    nearestBuildingId: r.nearest_building_id,
    nearestBuildingName: r.nearest_building_name,
    nearestDistanceM: r.nearest_distance_m,
    nearbyBuildings: r.nearby_buildings || [],
    selectedSourceId: r.selected_source_id,
    selectedSourceName: r.selected_source_name,
    selectedDestinationId: r.selected_destination_id,
    selectedDestinationName: r.selected_destination_name,
    sourceMode: r.source_mode,
    mapContext: r.map_context || null,
    status: r.status,
    adminNote: r.admin_note,
    reviewedBy: r.reviewed_by,
    reviewedAt: r.reviewed_at,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

async function create(data) {
  // Idempotent by client_report_id: offline clients may retry safely.
  const existing = await query('SELECT report_id FROM location_issue_reports WHERE client_report_id=$1', [data.clientReportId]);
  if (existing.rows[0]) {
    const { rows } = await query('SELECT * FROM location_issue_reports WHERE client_report_id=$1', [data.clientReportId]);
    return { ...mapRow(rows[0]), duplicate: true };
  }
  const { rows } = await query(
    `INSERT INTO location_issue_reports
      (client_report_id, category, description, latitude, longitude, accuracy_m, observed_at,
       nearest_building_id, nearest_building_name, nearest_distance_m, nearby_buildings,
       selected_source_id, selected_source_name, selected_destination_id, selected_destination_name,
       source_mode, map_context)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)
     RETURNING *`,
    [
      data.clientReportId,
      data.category,
      data.description || '',
      data.latitude ?? null,
      data.longitude ?? null,
      data.accuracyM ?? null,
      data.observedAt ?? null,
      data.nearestBuildingId ?? null,
      data.nearestBuildingName ?? null,
      data.nearestDistanceM ?? null,
      data.nearbyBuildings ? JSON.stringify(data.nearbyBuildings) : null,
      data.selectedSourceId ?? null,
      data.selectedSourceName ?? null,
      data.selectedDestinationId ?? null,
      data.selectedDestinationName ?? null,
      data.sourceMode ?? null,
      data.mapContext ? JSON.stringify(data.mapContext) : null,
    ]);
  const report = { ...mapRow(rows[0]), duplicate: false };

  // Best-effort notify admins/superadmins by email (do not fail report submission).
  try {
    const admins = await query("SELECT email, name FROM users WHERE role IN ('admin','super_admin') AND account_status='active' AND email IS NOT NULL");
    const recipients = admins.rows.map((r) => r.email).filter(Boolean);
    if (recipients.length) {
      const lines = [
        'A navigation/location issue was reported in SMVITM Campus Navigation.',
        '',
        `Category: ${report.category}`,
        `Description: ${report.description || '(none)'}`,
        `Observed at: ${report.observedAt || report.createdAt || ''}`,
        `GPS: ${report.latitude != null && report.longitude != null ? `${report.latitude}, ${report.longitude}` : 'n/a'}${report.accuracyM != null ? ` (?${Math.round(report.accuracyM)} m)` : ''}`,
        `Nearest building: ${report.nearestBuildingName || 'n/a'}${report.nearestDistanceM != null ? ` (${Math.round(report.nearestDistanceM)} m)` : ''}`,
        `Selected source: ${report.selectedSourceName || 'n/a'} (${report.sourceMode || 'n/a'})`,
        `Selected destination: ${report.selectedDestinationName || 'n/a'}`,
        `Report ID: ${report.reportId}`,
        '',
        'Please review this in the admin dashboard (Location issues).',
      ];
      await Promise.allSettled(recipients.map((to) => sendMail({
        to,
        subject: `[SMVITM Nav] Location issue: ${report.category}`,
        text: lines.join('\n'),
      })));
    }
  } catch (e) {
    console.warn('[location-issues] email notify failed:', e?.message || e);
  }

  return report;
}

async function list({ status, limit = 100, offset = 0 } = {}) {
  const params = [];
  const where = [];
  if (status) { params.push(status); where.push(`status=$${params.length}`); }
  params.push(limit, offset);
  const w = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const { rows } = await query(
    `SELECT * FROM location_issue_reports ${w} ORDER BY created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params);
  return rows.map(mapRow);
}

async function update(user, id, data) {
  const { rows } = await query(
    `UPDATE location_issue_reports
        SET status = COALESCE($2, status),
            admin_note = COALESCE($3, admin_note),
            reviewed_by = $4,
            reviewed_at = now(),
            updated_at = now()
      WHERE report_id=$1 RETURNING *`,
    [id, data.status ?? null, data.adminNote ?? null, user.id]);
  if (!rows[0]) throw notFound('Location issue report');
  return mapRow(rows[0]);
}

module.exports = { create, list, update };
