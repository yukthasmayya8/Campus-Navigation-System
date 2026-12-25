const router = require('express').Router();
const asyncHandler = require('../utils/asyncHandler');
const { badRequest } = require('../utils/errors');
const S = require('../utils/schemas');
const { z, id } = S;
const locations = require('../services/locations');
const routes = require('../services/routes');
const suggestions = require('../services/locationSuggestions');

router.get('/locations', asyncHandler(async (req, res) => res.json({ items: await locations.listActive() })));

router.get('/locations/search', asyncHandler(async (req, res) => {
  const { q, limit } = z.object({ q: z.string().max(100).default(''), limit: z.coerce.number().int().min(1).max(25).default(10) }).parse(req.query);
  res.json({ items: await locations.searchActive(q, limit) });
}));

router.get('/locations/nearest', asyncHandler(async (req, res) => {
  const q = z.object({ lat: z.coerce.number().min(-90).max(90), lng: z.coerce.number().min(-180).max(180),
    limit: z.coerce.number().int().min(1).max(10).default(3) }).safeParse(req.query);
  if (!q.success) throw badRequest('Query parameters "lat" and "lng" must be valid coordinates');
  res.json({ items: await locations.nearestActive(q.data.lat, q.data.lng, q.data.limit) });
}));

router.get('/locations/:id', asyncHandler(async (req, res) => res.json(await locations.getActive(id.parse(req.params.id)))));

// GET /api/routes?from=<startId>&to=<destId>  -> eligible recorded alternatives + graph-computed routes
router.get('/routes', asyncHandler(async (req, res) => {
  const q = z.object({
    from: id,
    to: id,
    avoidStairs: z.coerce.boolean().optional(),
    preferCovered: z.coerce.boolean().optional(),
    preferRamp: z.coerce.boolean().optional(),
  }).safeParse(req.query);
  if (!q.success) throw badRequest('Query parameters "from" and "to" must be location IDs');
  const result = await routes.getEligibleRoutes(q.data.from, q.data.to, {
    avoidStairs: q.data.avoidStairs === true,
    preferCovered: q.data.preferCovered === true,
    preferRamp: q.data.preferRamp === true,
  });
  res.json({
    items: result.items || [],
    graphRoute: result.graphRoute || null,
    message: result.message || (result.graphRoute ? 'A path is available via the verified walking network.' : undefined),
  });
}));

// One-shot download for the offline cache: all active locations + all eligible routes with full geometry.
router.get('/offline/snapshot', asyncHandler(async (req, res) => {
  const [locs, rts] = await Promise.all([locations.listActive(), routes.publishedForOffline()]);
  res.json({ generatedAt: new Date().toISOString(), locations: locs, routes: rts });
}));

router.post('/location-suggestions', asyncHandler(async (req, res) => {
  res.status(201).json(await suggestions.create(S.locationSuggestionCreate.parse(req.body)));
}));

// User-submitted location/GPS issue report (idempotent by clientReportId for offline sync).
router.post('/location-issues', asyncHandler(async (req, res) => {
  const body = z.object({
    clientReportId: z.string().trim().min(8).max(120),
    category: z.string().trim().min(1).max(80),
    description: z.string().trim().max(4000).optional().default(''),
    latitude: z.number().finite().min(-90).max(90).nullable().optional(),
    longitude: z.number().finite().min(-180).max(180).nullable().optional(),
    accuracyM: z.number().finite().min(0).max(100000).nullable().optional(),
    observedAt: z.string().datetime().nullable().optional(),
    nearestBuildingId: id.nullable().optional(),
    nearestBuildingName: z.string().trim().max(150).nullable().optional(),
    nearestDistanceM: z.number().finite().min(0).max(100000).nullable().optional(),
    nearbyBuildings: z.array(z.object({
      locationId: id.optional(), name: z.string().max(150), distanceMeters: z.number().finite().min(0).max(100000).nullable().optional(),
    })).max(20).optional(),
    selectedSourceId: id.nullable().optional(),
    selectedSourceName: z.string().trim().max(150).nullable().optional(),
    selectedDestinationId: id.nullable().optional(),
    selectedDestinationName: z.string().trim().max(150).nullable().optional(),
    sourceMode: z.string().trim().max(30).nullable().optional(),
    mapContext: z.record(z.any()).nullable().optional(),
  }).parse(req.body);
  const result = await require('../services/locationIssues').create(body);
  res.status(result.duplicate ? 200 : 201).json(result);
}));

module.exports = router;
