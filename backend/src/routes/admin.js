const router = require('express').Router();
const multer = require('multer');
const asyncHandler = require('../utils/asyncHandler');
const config = require('../config');
const { badRequest } = require('../utils/errors');
const S = require('../utils/schemas');
const { requireAdmin, requireSuperAdmin } = require('../middleware/auth');
const { query } = require('../db');
const locations = require('../services/locations');
const routes = require('../services/routes');
const suggestions = require('../services/locationSuggestions');
const users = require('../services/users');
const { buildWalkingGraphFromPublished } = require('../services/routes');
const { saveImage } = require('../services/storage');
const trash = require('../services/trash');

const { z, id } = S;
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxImageBytes, files: 1 } });
const versionParam = z.coerce.number().int().min(1);

/* ===== Locations (Admin + Super Admin) ===== */
router.get('/locations', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({
    status: z.enum(['active', 'inactive']).optional(),
    category: z.string().trim().max(60).optional(),
    q: z.string().max(100).optional(),
  }).parse(req.query);
  res.json({ items: await locations.listAll(q) });
}));
router.get('/locations/nearby', requireAdmin, asyncHandler(async (req, res) => { // "is this already registered?"
  const q = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180) }).parse(req.query);
  res.json({ radiusMeters: config.duplicateRadiusM, items: await locations.findNearby({ query }, q.lat, q.lng) });
}));
router.get('/locations/:id', requireAdmin, asyncHandler(async (req, res) => res.json(await locations.getAny(id.parse(req.params.id)))));
router.post('/locations', requireAdmin, asyncHandler(async (req, res) =>
  res.status(201).json(await locations.create(req.user, S.locationCreate.parse(req.body)))));
router.put('/locations/:id', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.update(req.user, id.parse(req.params.id), S.locationUpdate.parse(req.body)))));
router.post('/locations/:id/deactivate', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.setStatus(req.user, id.parse(req.params.id), S.expected.parse(req.body).expectedVersion, 'inactive'))));
router.post('/locations/:id/reactivate', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.setStatus(req.user, id.parse(req.params.id), S.expected.parse(req.body).expectedVersion, 'active'))));
router.delete('/locations/:id', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.softDelete(req.user, id.parse(req.params.id), S.expected.parse(req.body).expectedVersion))));

/* ===== Trash (restore: Super Admin; permanent delete: Super Admin) ===== */
router.get('/trash', requireAdmin, asyncHandler(async (req, res) => {
  const [locs, rts] = await Promise.all([locations.listTrash(), routes.listTrash()]);
  res.json({ retentionDays: config.trashRetentionDays, locations: locs, routes: rts });
}));
router.post('/trash/locations/:id/restore', requireSuperAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.restoreDeleted(req.user, id.parse(req.params.id)))));
router.delete('/trash/locations/:id', requireSuperAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.purgeDeleted(req.user, id.parse(req.params.id)))));
router.post('/trash/routes/:id/restore', requireSuperAdmin, asyncHandler(async (req, res) =>
  res.json(await routes.restoreDeleted(req.user, id.parse(req.params.id)))));
router.delete('/trash/routes/:id', requireSuperAdmin, asyncHandler(async (req, res) =>
  res.json(await routes.purgeDeleted(req.user, id.parse(req.params.id)))));

router.post('/uploads/image', requireAdmin, upload.single('image'), asyncHandler(async (req, res) => {
  if (!req.file) throw badRequest('Send the image as multipart field "image"');
  res.status(201).json(await saveImage(req.file.buffer));
}));

/* ===== Location history (Admin view; Super Admin restore) ===== */
router.get('/locations/:id/versions', requireAdmin, asyncHandler(async (req, res) => {
  const p = S.pagination.parse(req.query);
  res.json(await locations.history(id.parse(req.params.id), p.limit, p.offset));
}));
router.get('/locations/:id/versions/compare', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({ from: versionParam, to: versionParam }).parse(req.query);
  res.json(await locations.compare(id.parse(req.params.id), q.from, q.to));
}));
router.get('/locations/:id/versions/:n', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await locations.getVersion(id.parse(req.params.id), versionParam.parse(req.params.n)))));
router.post('/locations/:id/restore', requireSuperAdmin, asyncHandler(async (req, res) => {
  const b = S.restore.parse(req.body);
  res.json(await locations.restore(req.user, id.parse(req.params.id), b.versionNumber, b.expectedVersion));
}));

/* ===== Location suggestions (Admin review) ===== */
router.get('/location-suggestions', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({ status: z.enum(['pending', 'approved', 'rejected']).optional() }).merge(S.pagination).parse(req.query);
  res.json(await suggestions.list(q));
}));
router.get('/location-suggestions/:id', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await suggestions.get(id.parse(req.params.id)))));
router.put('/location-suggestions/:id', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await suggestions.update(req.user, id.parse(req.params.id), S.locationSuggestionUpdate.parse(req.body)))));
router.post('/location-suggestions/:id/approve', requireAdmin, asyncHandler(async (req, res) => {
  const b = z.object({ confirmNearby: z.boolean().optional() }).parse(req.body || {});
  res.json(await suggestions.approve(req.user, id.parse(req.params.id), b));
}));
router.post('/location-suggestions/:id/reject', requireAdmin, asyncHandler(async (req, res) => {
  const b = z.object({ notes: z.string().trim().max(2000).optional() }).parse(req.body || {});
  res.json(await suggestions.reject(req.user, id.parse(req.params.id), b.notes));
}));

/* ===== Routes ===== */
router.get('/routes', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({
    status: z.enum(['draft', 'active', 'inactive']).optional(),
    sourceLocationId: id.optional(), destinationLocationId: id.optional(),
  }).merge(S.pagination).parse(req.query);
  res.json(await routes.listAdmin(q));
}));
router.get('/routes-calculated/pairs', requireAdmin, asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 60));
  const items = await routes.listCalculatedPairs(limit);
  res.json({ items });
}));
router.get('/routes-calculated/preview', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({ from: id, to: id }).safeParse(req.query);
  if (!q.success) throw badRequest('Query parameters "from" and "to" must be location IDs');
  const data = await routes.getCalculatedPreview(q.data.from, q.data.to);
  res.json(data);
}));
router.get('/routes/:id', requireAdmin, asyncHandler(async (req, res) => res.json(await routes.getAdmin(id.parse(req.params.id)))));
router.post('/routes', requireAdmin, asyncHandler(async (req, res) =>
  res.status(201).json(await routes.createDraft(req.user, S.routeCreate.parse(req.body)))));
router.post('/routes/:id/points', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await routes.appendPoints(req.user, id.parse(req.params.id), S.pointsBatch.parse(req.body).points))));
router.put('/routes/:id', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await routes.update(req.user, id.parse(req.params.id), S.routeUpdate.parse(req.body)))));
for (const kind of ['publish', 'deactivate', 'reactivate']) {
  router.post(`/routes/:id/${kind}`, requireAdmin, asyncHandler(async (req, res) => {
    const routeId = id.parse(req.params.id);
    if (kind === 'publish') {
      const body = S.statusChange.parse(req.body);
      return res.json(await routes.changeStatus(req.user, routeId, body.expectedVersion, kind, body));
    }
    return res.json(await routes.changeStatus(req.user, routeId, S.expected.parse(req.body).expectedVersion, kind));
  }));
}
router.post('/routes/:id/approve', requireSuperAdmin, asyncHandler(async (req, res) => {
  const body = S.statusChange.parse(req.body);
  res.json(await routes.approve(req.user, id.parse(req.params.id), body.expectedVersion, body));
}));
router.post('/routes/:id/trash', requireAdmin, asyncHandler(async (req, res) => {
  const routeId = id.parse(req.params.id);
  const detail = await routes.getAdmin(routeId);
  if (detail.status === 'draft') return res.json(await routes.discardDraft(req.user, routeId));
  const expected = S.expected.parse(req.body).expectedVersion;
  return res.json(await routes.softDelete(req.user, routeId, expected));
}));
router.delete('/routes/:id', requireAdmin, asyncHandler(async (req, res) => {
  const routeId = id.parse(req.params.id);
  const detail = await routes.getAdmin(routeId);
  // Drafts are still discardable; published/inactive routes go to the trash and
  // can be restored by a Super Admin.
  if (detail.status === 'draft') return res.json(await routes.discardDraft(req.user, routeId));
  const expected = S.expected.parse(req.body).expectedVersion;
  return res.json(await routes.softDelete(req.user, routeId, expected));
}));

router.get('/routes/:id/versions', requireAdmin, asyncHandler(async (req, res) => {
  const p = S.pagination.parse(req.query);
  res.json(await routes.history(id.parse(req.params.id), p.limit, p.offset));
}));
router.get('/routes/:id/versions/compare', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({ from: versionParam, to: versionParam }).parse(req.query);
  res.json(await routes.compare(id.parse(req.params.id), q.from, q.to));
}));
router.get('/routes/:id/versions/:n', requireAdmin, asyncHandler(async (req, res) =>
  res.json(await routes.getVersion(id.parse(req.params.id), versionParam.parse(req.params.n)))));
router.post('/routes/:id/restore', requireSuperAdmin, asyncHandler(async (req, res) => {
  const b = S.restore.parse(req.body);
  res.json(await routes.restore(req.user, id.parse(req.params.id), b.versionNumber, b.expectedVersion));
}));

/* ===== Super Admin only ===== */
/* ===== Location issues (Admin) ===== */
router.get('/location-issues', requireAdmin, asyncHandler(async (req, res) => {
  const q = z.object({ status: z.enum(['open','reviewing','resolved','dismissed','duplicate']).optional() }).parse(req.query);
  res.json({ items: await require('../services/locationIssues').list(q) });
}));
router.patch('/location-issues/:id', requireAdmin, asyncHandler(async (req, res) => {
  const body = z.object({
    status: z.enum(['open','reviewing','resolved','dismissed','duplicate']).optional(),
    adminNote: z.string().trim().max(4000).nullable().optional(),
  }).parse(req.body);
  res.json(await require('../services/locationIssues').update(req.user, id.parse(req.params.id), body));
}));

router.get('/audit-logs', requireSuperAdmin, asyncHandler(async (req, res) => {
  const q = z.object({
    entityType: z.enum(['location', 'route', 'user']).optional(),
    entityId: id.optional(),
    action: z.string().trim().max(120).optional(),
    from: z.string().datetime({ offset: true }).optional(),
    to: z.string().datetime({ offset: true }).optional(),
  }).merge(S.pagination).parse(req.query);
  const params = []; const where = [];
  if (q.entityType) { params.push(q.entityType); where.push(`a.entity_type=$${params.length}`); }
  if (q.entityId) { params.push(q.entityId); where.push(`a.entity_id=$${params.length}`); }
  if (q.action) { params.push(`%${q.action}%`); where.push(`a.action ILIKE $${params.length}`); }
  if (q.from) { params.push(q.from); where.push(`a.timestamp >= $${params.length}`); }
  if (q.to) { params.push(q.to); where.push(`a.timestamp <= $${params.length}`); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const { rows: c } = await query(`SELECT count(*) AS n FROM audit_logs a ${w}`, params);
  params.push(q.limit, q.offset);
  const { rows } = await query(`SELECT a.log_id, a.administrator_id, u.name AS administrator_name, a.action, a.entity_type, a.entity_id,
      a.previous_data, a.new_data, a.timestamp
    FROM audit_logs a LEFT JOIN users u ON u.user_id = a.administrator_id
    ${w} ORDER BY a.log_id DESC LIMIT $${params.length - 1} OFFSET $${params.length}`, params);
  res.json({ total: c[0].n, limit: q.limit, offset: q.offset, items: rows.map((r) => ({ logId: r.log_id, administratorId: r.administrator_id,
    administratorName: r.administrator_name, action: r.action, entityType: r.entity_type, entityId: r.entity_id,
    previousData: r.previous_data, newData: r.new_data, timestamp: r.timestamp })) });
}));

router.get('/users', requireSuperAdmin, asyncHandler(async (req, res) => res.json({ items: await users.list() })));
router.post('/users', requireSuperAdmin, asyncHandler(async (req, res) => {
  const b = z.object({ name: S.name.max(120), email: S.email, role: z.enum(['admin', 'super_admin']).default('admin'),
    temporaryPassword: S.password.optional() }).strict().parse(req.body);
  res.status(201).json(await users.create(req.user, b));
}));
router.patch('/users/:id', requireSuperAdmin, asyncHandler(async (req, res) => {
  const b = z.object({ name: S.name.max(120).optional(), role: z.enum(['admin', 'super_admin']).optional(),
    accountStatus: z.enum(['active', 'inactive']).optional() }).strict().refine((o) => Object.keys(o).length, 'Nothing to update').parse(req.body);
  res.json(await users.update(req.user, id.parse(req.params.id), b));
}));

/* ===== Walking Graph ===== */
router.get('/walking-graph', requireAdmin, asyncHandler(async (req, res) => {
  const graph = await buildWalkingGraphFromPublished();
  res.json({ nodes: graph.nodes, edges: graph.edges, nodeCount: graph.nodes.length, edgeCount: graph.edges.length });
}));

router.get('/walking-route', requireAdmin, asyncHandler(async (req, res) => {
  const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(req.query);
  const result = await routes.calculateGraphRoute(from, to);
  if (!result) return res.json({ error: 'No connected walking path found between these locations.' });
  res.json(result);
}));

module.exports = router;
