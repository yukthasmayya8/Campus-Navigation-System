# Architecture — SMVITM Campus Navigation System

**Document date:** 2026-12-02

## 1. System overview

```text
+--------------------------------------------------------------+
| Browser (public)          Browser (admin)                       |
|  HTTPS  ->  Netlify (CDN)    HTTPS  ->  Netlify (admin SPA)     |
+----------+-----------------+            +------------------------+
           |  REST + HTTP-only cookie      |  same
           v                              v
+--------------------------------------------------------------+
| Render / Express backend (single service)                    |
|  /api/public, /api/auth, /api/admin, /api/offline, /api/health|
|  middleware: auth (cookie+JWT), roles, password-change,     |
|             rate limit, helmet, error mapping               |
+----------+----------------------+----------------------+
           | PostgreSQL protocol   | PostgreSQL protocol
           v                      v
+--------------------------------------------------------------+
| Neon / PostgreSQL 18 + PostGIS 3.x                          |
|  locations, routes, route_points, route_waypoints,         |
|  location_versions, route_versions, audit_logs, users...  |
+--------------------------------------------------------------+
           ^
           |
           | object storage (future) / local uploads today
           v
+--------------------------------------------------------------+
| Image storage (local today; object storage planned)         |
+--------------------------------------------------------------+
```

## 2. Request/data flows

### 2.1 Public route planning and navigation

```text
PublicPage
  -> GET /api/locations            (public)      [public]
  -> GET /api/routes?from=&to=     (public)      [published only]
  -> GET /api/offline/snapshot    (offline)     [cached copy]
  -> browser geolocation.watchPosition -> GpsFilter (geo.js)
  -> PathTracker (tracker.js): map-match to recorded polyline
  -> off-path (3 sustained fixes, max(30m, acc*2))
  -> arrival (final segment, 15m + min(acc,5m))
  -> optional recovery: alternativeFromPosition (routeGraph.js)
      -> user must confirm; never automatic
```

Key invariant: the only route source is published geometry. The app never synthesizes a path from roads or building points; when no published path is usable it reports failure.

### 2.2 Admin recording and publishing

```text
AdminRecorder (frontend) -> POST /api/admin/routes/:id/points (batch, idempotent by sequenceNumber)
  -> draft state, versions, audit via withTransaction
Admin -> POST /api/admin/routes/:id/publish
  -> >= 2 points, endpoints + waypoints active
  -> compute GPS gaps (consecutive recordedAt > GPS_GAP_AFTER_MS default 15s)
  -> 409 GPS_GAPS_UNACKNOWLEDGED unless acknowledgeGaps == true
  -> status draft -> active, version bump, audit
```

### 2.3 Auth and data integrity

- HTTP-only cookie (`campus_nav_token`) with JWT; roles Admin vs Super Admin enforced server-side per request.
- Optimistic locking: every mutating admin entity requires `expectedVersion`; stale writes -> `409 VERSION_CONFLICT`.
- Transactions wrap version + audit writes.

## 3. Component map

| Concern | Location |
| --- | --- |
| HTTP surface | `backend/src/routes/{public,auth,admin}.js` |
| Business logic | `backend/src/services/{locations,routes,users,audit,locationSuggestions,mailer,storage}.js` |
| Cross-cutting | `backend/src/middleware/{auth,error}.js`, `backend/src/app.js`, `backend/src/config.js` |
| Schema | `backend/db/schema.sql` (idempotent) |
| Frontend public nav | `frontend/src/pages/PublicPage.jsx`, `lib/{geo,tracker,routeGraph,gpsThresholds,geolocation,buildingDetection,offline,speech}.js`, `hooks/{useCompass,useWakeLock,useFieldSurvey,useGpsRecorder}.js` |
| Frontend admin | `frontend/src/components/admin/*.jsx` |

## 4. Data model summary

- `locations` (reference coordinates + survey metadata), `routes` + `route_points` + `route_waypoints`, `location_versions` / `route_versions` (snapshots), `audit_logs`, `users` / `roles` / `password_reset_tokens`.

Full field detail: `README.md` (Data model) and `docs/api-contracts.yaml`.

## 5. Deployment topology

Netlify (static SPA) -> HTTPS -> Render (Express + Postgres via Neon) -> PostgreSQL+PostGIS. See `docs/DEPLOYMENT_RUNBOOK.md`.

---

Maintained by the Phase A/B/C/D/E deliverables. See `docs/FINAL_TRUTH_REPORT.md` for status.
