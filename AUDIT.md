# Audit / Fix Report (Campus Navigation)

## Phase 0 - Architecture map (short)
- **Data**: `locations` (buildings/places), `routes` (source/destination, directionality, status, flags), `route_points` (ordered lat/lng/accuracy/recorded_at), `route_waypoints` (named stops). Version/audit tables exist for admin edits.
- **Public API**: `GET /api/locations`, `GET /api/routes?from&to` returns recorded route alternatives (`items`, hydrated with full `points`) and optionally `graphRoute` (walking-network path with `geometry`/`distance`); `GET /api/offline/snapshot` returns active locations + published routes with points.
- **Frontend flow**: `PublicPage.jsx` loads locations/routes; `findRoutes()` calls `getRoutes()` and stores selected route; preview renders via `MapView` using `routeParts(route)` (segments or time-split points). `Start navigation` -> `startNav()` -> resolves route, creates `PathTracker(route.points, {segments})`, starts geolocation watch, sets `navigating`. `MapView` draws route + remainingRoute; nav panel reads `navInfo` from tracker. `tracker.js` does GPS filter + snap-to-segment progress/off-route/arrival.

## Findings (root-cause focused)

| id | file:line | issue | why it blocked/hurt navigation | fix | test/status |
|---|---|---|---|---|---|
| F1 | `frontend/src/pages/PublicPage.jsx` startNav / chooseRoute | `startNav()` resolved route via `pickNavigationRoute()` which required `route.points.length>0`; graph/geometry-shaped routes could be previewed (MapView accepts segments/points) but rejected at start. `chooseRoute()` did not sync `selectedRef.current`. | **Primary bug**: preview shows route, Start shows "No walkable route geometry..." or nothing because selected/ref shape mismatch/stale ref. | Added `normalizeRoute/normalizeRoutePoints` (accepts points/geometry/segments/lat,lng, computes distance). `pickNavigationRoute` normalizes fallback shapes. `chooseRoute/startNav/restore/findRoutes` keep the same normalized active route in state + `selectedRef`. `startNav` logs + shows debug on failure. | `frontend/test/logic.test.js` added "normalizeRoute accepts geometry..." (passes); existing tests pass. |
| F2 | `frontend/src/pages/PublicPage.jsx` findRoutes graph pseudo-route | graphRoute mapped `distanceMeters: graphRoute.distance` but route object not normalized consistently. | Graph-network routes could carry inconsistent fields. | Normalized all displayed routes; normalizeRoute handles `distance`/`distanceMeters`. | covered by normalize test. |
| F3 | `frontend/src/pages/PublicPage.jsx` restore session | Restored route only when `saved.route.points.length` existed; ref not synced. | Reloaded active route could fail to start for non-standard shape. | Restore uses `normalizeRoute` and sets `selectedRef`. | code fix. |
| F4 | `frontend/src/lib/routeLogic.js` pickNavigationRoute | Only accepted `points` or `geometry`; did not normalize lat/lng/segments/array points. | Same class as F1. | Unified normalization; preserves identity for already-valid route objects. | existing pickNavigationRoute test still passes. |
| F5 | Dev verification | No easy way to reproduce movement locally without real GPS. | Hard to verify live nav. | Added dev-only GPS simulator (`frontend/src/lib/gpsSimulator.js`, enabled by `?simulate=1` on localhost/dev) that replays route points through the same fix pipeline, including initial poor-accuracy fixes. | build passes. |

## Root cause (original bug)
1. Preview and Start used different route-shape assumptions: `MapView` could draw from `segments`/`points`, but `startNav()` accepted only routes with `points[]` (or a narrow `geometry` fallback) and rejected otherwise.
2. The selected route reference was not consistently synchronized (`chooseRoute`/restore didn't set `selectedRef`), so Start could resolve a stale/null route while preview showed another.
3. Start did not normalize the route before building the `PathTracker`, so valid-but-differently-shaped routes (notably graph/network geometry) produced the "No walkable route geometry..." message or a no-op start. The fix makes one normalized active route object the single source for preview and navigation.

## Not changed / notes
- No production DB/deployed services touched. No secrets committed. No git commit made.
- Local Postgres/PostGIS and Docker are not installed in this environment, so full local backend+DB runtime and Playwright end-to-end against seeded DB could not be executed here. Frontend build and all existing frontend tests pass; backend logic tests pass.
- Existing turn/voice/off-route/reroute logic retained; navigation now uses the same normalized route object as preview.

## How to run (local, per README)
1. Create local Postgres+PostGIS DB `campus_nav` (or use a separate Neon branch) and set `backend/.env` `DATABASE_URL`.
2. Backend: `cd backend && npm install && npm run migrate && npm run seed:superadmin && npm run dev` (http://localhost:4000).
3. Frontend: `cd frontend && npm install && npm run dev` (http://localhost:5173).
4. Dev GPS sim: open app with `?simulate=1` (localhost/dev only) and press Start navigation; simulator replays selected route points.

## Tests run
- `frontend`: `node --test test/logic.test.js` PASS; `npm test` PASS (72 tests). `npm run build` PASS.
- `backend`: `node --test test/logic.test.js` PASS (13 tests). Integration tests require a Postgres test DB (not available here).
