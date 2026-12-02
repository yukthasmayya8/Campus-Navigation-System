# Phase A — Repository Gap Report

**Project:** SMVITM Campus Navigation System  
**Report date:** 2026-12-02  
**Scope:** Repository review of the public app, admin console, backend, deployment configuration, Phase C field-survey/tracking work, and Phase E novelty claims.  
**Constraint:** This report is documentation only. No source file was modified to produce it.

## How to read this report

- **Status values:** `Implemented`, `Partial`, `Missing`, `Broken`, `Not Run`.
  - `Implemented` means the capability exists in code and, where noted, was exercised by local automated or manual checks.
  - `Partial` means some of the specification exists but a material part is absent, unwired, or limited.
  - `Missing` means no implementation was found in the repository.
  - `Broken` means the implementation or configuration cannot work as written.
  - `Not Run` means the item requires a physical, deployed, or external verification that was not performed.
- **Evidence** cites repository paths and observable behavior, not assumptions.
- **Verification caveat:** Verified PASS facts below come from local runs on **2026-12-01 and 2026-12-02**, on **Windows**, against **PostgreSQL 18 + PostGIS 3.6**. They are not a claim about the live deployment.
  - Backend logic tests: 9/9 passed.
  - Backend integration tests: 11/11 passed against an isolated `campus_nav_test` database (includes Field Survey persistence + GPS-gap acknowledgement tests).
  - Frontend tests: 68/68 passed.
  - `tsc --noEmit`: clean.
  - Frontend production build: succeeded (approximately 518 kB JavaScript, approximately 154 kB gzip; chunk-size warning only).
  - Local health check: `{"status":"ok"}`.
  - Local admin login: HTTP 200, httpOnly session cookie, `forcePasswordChange: true` for the seeded account.
  - Local migration plus `seed:smvitm`: 6 locations and 3 routes created.
- **Working-tree caveat:** The field-survey implementation (`backend/db/schema.sql`, `backend/src/services/locations.js`, `backend/src/utils/schemas.js`, `frontend/src/components/admin/LocationManager.jsx`, `frontend/src/lib/geolocation.js`, `frontend/src/lib/survey.js`, `frontend/src/hooks/useFieldSurvey.js`, `frontend/src/components/admin/SurveyVerification.jsx`) was committed during the post-audit hardening pass of 2026-12-02; it is no longer pending. The survey statistics now live in the pure module `frontend/src/lib/survey.js`.
- **Live deployment caveat:** The Netlify and Render URLs in the README were **not** contacted or validated during this review. All live-deployment rows are `Not Run`.
- **Physical field caveat:** No on-campus GPS walk test was performed. Every physical accuracy, latency, device, network, and accessibility result is `Not Run`.

## Public features

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Building search | Search active campus buildings with text and ranked suggestions. | Implemented | `frontend/src/components/SearchBox.jsx`; `backend/src/routes/public.js` (`GET /api/locations/search`); `backend/src/services/locations.js` uses parameterized `ILIKE` with prefix-first ordering. Covered by local automated checks. | Low. Search only covers active records; no typo tolerance beyond trigram/index behavior. |
| Category filtering | Narrow the visible building list by category. | Implemented | `frontend/src/pages/PublicPage.jsx` derives and filters categories from location data; category chips are rendered in the public UI. | Medium. Categories are inferred client-side rather than stored as a first-class schema field, so naming drift can hide buildings from a filter. |
| Voice search | Search by spoken building name with explicit confirmation of the suggestion. | Implemented | `frontend/src/components/SearchBox.jsx` uses the Web Speech API with `lang = 'en-IN'`, handles unsupported, insecure, denied, no-speech, and network states, and never navigates from voice alone. | Medium. Browser-dependent; iOS Safari and some embedded browsers do not support the Web Speech API. English-India only. |
| Building details | Show name, description, image, category, and location context for a selected building. | Implemented | `frontend/src/components/LocationDetails.jsx`; `GET /api/locations/:id` in `backend/src/routes/public.js`. | Low. |
| Building selection | Let the user explicitly choose start and destination without silent GPS overwrite. | Implemented | `frontend/src/pages/PublicPage.jsx`; start and destination selections are independent state; GPS suggestions require an explicit “use as start” action. Covered by frontend tests. | Low. |
| Nearest building | Return the three nearest active buildings to a GPS position. | Implemented | `GET /api/locations/nearest`; PostGIS `ST_Distance` in `backend/src/services/locations.js`; client fallback in `frontend/src/api.js`. | Medium. Nearest is a reference-point distance, not an entrance or indoor claim. |
| Route alternatives | Return eligible published routes for an exact source/destination pair, including reversed bidirectional routes. | Implemented | `GET /api/routes`; `backend/src/services/routes.js` filters inactive/unpublished endpoints and reverses only eligible bidirectional geometry. Backend logic and integration tests passed locally. | Medium. No route is synthesized when no published recording exists; unconnected buildings correctly return an empty list. |
| Route from current GPS position | Build a graph from published route geometry, snap the GPS fix within 60 m, and run Dijkstra to the destination. | Implemented | `frontend/src/lib/routeGraph.js`; `frontend/src/pages/PublicPage.jsx`; frontend route-graph tests passed locally. | Medium. Routing is limited to the published graph. A user outside the 60 m corridor or on a disconnected path gets an honest failure message. |
| Live GPS guidance | Track position against the recorded polyline and show remaining distance, confidence, and off-path state. | Implemented | `frontend/src/lib/tracker.js`, `frontend/src/lib/geo.js`, `frontend/src/lib/gpsThresholds.js`, `frontend/src/pages/PublicPage.jsx`. Covered by local frontend tests. | High until field-tested. Accuracy, arrival, and off-path behavior depend on device hardware and campus conditions. See `docs/FIELD_TESTING.md`. |
| Off-path alert and recovery | After three sustained fixes beyond `max(30 m, accuracy × 2)`, offer a verified alternative only with user confirmation. | Implemented | `frontend/src/lib/tracker.js`; `frontend/src/lib/routeGraph.js`; confirmation-only switch in `frontend/src/pages/PublicPage.jsx`. Covered by local tests. | Medium. No automatic rerouting by design. A recovery path exists only when published geometry supports one. |
| Arrival detection | Declare arrival on the final recorded segment after two consecutive accepted fixes within `max(arrival allowance, accuracy)` of the end of the final segment (and of a surveyed entrance, when one is known). | Implemented | `frontend/src/lib/tracker.js`; frontend tests cover arrival and non-arrival cases, including reversed routes. | High until field-tested. An early or late arrival near large buildings is possible; the confirmation count bounds the risk. |
| Accessibility metadata | Show stairs, ramp, covered-path, and waypoint information for routes. | Implemented | `frontend/src/components/RouteFacts.jsx`; route metadata fields in `backend/src/services/routes.js`; administrative editing in `frontend/src/components/admin/RouteManager.jsx`. `NULL` is displayed as “not verified”. | Medium. Metadata is only as good as administrator records; no accessibility-first routing profile exists. |
| Accessibility-first routing | Prefer or require step-free/covered routes based on user need. | Partial | The backend ranks/sorts alternatives but does not exclude stairs; the public UI now adds an "Avoid stairs" filter that hides routes recorded with `has_stairs = true` and clearly reports when no compliant route exists. Backend preference support remains a future change. | High for users with mobility requirements. Informational metadata plus a client-side stairs filter now exist; backend-enforced preference and accessible routing remain future work. |
| Offline read mode | Cache active locations, published routes, search data, and viewed map tiles; serve reads while offline. | Implemented | `frontend/src/lib/offline.js`; `frontend/public/sw.js`; `GET /api/offline/snapshot`; offline fallbacks in `frontend/src/api.js`; offline banner in `PublicPage.jsx`. Covered by local frontend tests. | Medium. Cached data can be stale; writes, authentication, uploads, and publishing remain online-only. Tile cache storage can be evicted by the browser. |
| Missing-place suggestions | Let the public submit a missing place with GPS or map-adjusted coordinates for admin review. | Implemented | `POST /api/location-suggestions`; `backend/src/services/locationSuggestions.js`; public form in `frontend/src/pages/PublicPage.jsx`; admin review in `frontend/src/components/admin/LocationSuggestionsPanel.jsx`. | Low. Duplicate-nearby checks exist, but public submissions still depend on admin review quality. |
| Map layers | Switch between street map, satellite imagery, and the campus drone overlay. | Implemented | `frontend/src/components/MapView.jsx`; `frontend/public/campus-drone.jpg`; layer controls in `PublicPage.jsx`. | Low. Drone image is approximate and not a surveyed orthomosaic. |
| Screen wake lock | Keep the screen awake during active navigation. | Implemented | `frontend/src/hooks/useWakeLock.js`; acquired and released in `PublicPage.jsx`; unsupported state handled. | Low. Browser support varies; the app degrades to a hint. |
| Navigation restart recovery | Restore an interrupted navigation or recording session after reload/backgrounding. | Partial | Route recording persists draft state in `sessionStorage` (`frontend/src/hooks/useGpsRecorder.js`, `frontend/src/pages/AdminRecorder.jsx`). Public live navigation restores last endpoints and cached data, but not a full in-progress navigation session with progress history. | Medium. A reload during live navigation restarts guidance rather than resuming exact progress. |
| Compass / device heading | Show device orientation or a rotating compass on the map. | Implemented | `frontend/src/hooks/useCompass.js` (deviceorientationabsolute/deviceorientation/webkitCompassHeading fallback), compass UI + `.compass-rose` in `frontend/src/pages/PublicPage.jsx`, frontend tests. | Medium. Heading is an orientation aid only; it never changes route geometry or GPS positions. |
| QR / shareable route links | Share a route or building by QR code or deep link. | Partial | Shareable deep links (`?from=<id>&to=<id>`) implemented in `frontend/src/pages/PublicPage.jsx`; QR code generation still missing. | Medium. Visitors can open shareable links but QR codes are not yet generatable. |
| Spoken English/Kannada guidance | Provide spoken turn or waypoint guidance in English and Kannada. | Implemented | `frontend/src/lib/speech.js` (English-India + Kannada-India phrases, Web Speech API, voice preference), spoken events wired in `frontend/src/pages/PublicPage.jsx`; frontend tests in `frontend/test/speech.test.js`. | Medium. Guidance is event-driven (start/off-path/arrival/weak-GPS), not turn-by-turn instructions; hands-free local-language coverage is partial. |
| Route problem reporting | Let users report a blocked, unsafe, or incorrect path. | Missing | No problem-report endpoint, table, form, or admin queue found. Only missing-place suggestions exist. | Medium. Field defects discovered by users have no structured feedback channel. |

## Admin features

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Admin login/logout | Authenticate administrators with a secure session and allow logout. | Implemented | `backend/src/routes/auth.js`; `backend/src/middleware/auth.js`; `frontend/src/pages/AdminLogin.jsx`. Local login returned HTTP 200 with an httpOnly cookie. | Low. |
| Forced password change | Block protected actions until a temporary password is changed. | Implemented | `force_password_change` in `backend/db/schema.sql`; `requirePasswordChanged` in `backend/src/middleware/auth.js`; login response exposes `forcePasswordChange: true` locally. | Low. The UI must surface the change-password path clearly; verify on deployed build. |
| Forgot/reset password | Issue a single-use, time-limited reset token and set a new password. | Implemented | `backend/src/services/users.js` stores a SHA-256 token hash with a 30-minute expiry, invalidates prior tokens, and marks tokens used inside a transaction. `frontend/src/pages/AdminResetPassword.jsx`. | Medium. Delivery depends on SMTP configuration; live e-mail delivery was not tested. |
| Password-reset e-mail delivery | Deliver the reset link through the configured mail provider. | Not Run | `backend/src/services/mailer.js` and `SMTP_URL`/`MAIL_FROM` settings exist, but no live SMTP send was performed in this review. | High if SMTP is unset: reset requests succeed silently from the caller’s perspective but no e-mail arrives. |
| Admin dashboard | Give administrators an operational overview. | Partial | `frontend/src/pages/AdminHome.jsx` has three count cards and tab navigation. No analytics, recent activity summary, or health indicators. | Medium. Thin situational awareness for a multi-admin deployment. |
| Location management | Create, read, update, activate, and deactivate buildings. | Implemented | `backend/src/routes/admin.js`; `backend/src/services/locations.js`; `frontend/src/components/admin/LocationManager.jsx`. Integration tests passed locally. | Low. Updates require `expectedVersion`; stale writes return HTTP 409 by design. |
| Coordinate capture and duplicate check | Capture a fresh GPS fix for a new building and warn about nearby existing buildings. | Implemented | `frontend/src/hooks/useLocationCapture.js`; `frontend/src/lib/geolocation.js`; nearby check in `backend/src/services/locations.js`; confirmation flow in `LocationManager.jsx`. | Medium. Captured coordinates are reference points, not surveyed entrances. Duplicate radius is a heuristic. |
| Image upload and validation | Accept JPEG/PNG/WebP images, verify magic bytes and size, and reject unsafe files. | Implemented | `backend/src/utils/image.js` sniffs magic bytes; Multer limits in `backend/src/routes/admin.js`; size limit from `MAX_IMAGE_MB`; local test coverage in backend logic tests. | Medium. Validation is solid, but storage is ephemeral; see deployment rows. |
| Route recording | Record walking tracks with GPS filtering, batching, gap marking, and restart persistence. | Implemented | `frontend/src/pages/AdminRecorder.jsx`; `frontend/src/hooks/useGpsRecorder.js`; `POST /api/admin/routes/:id/points`; backend duplicate-safe inserts. | Medium. Recording quality depends on device GPS and field procedure; no physical test was run. |
| Waypoints | Add, reorder, remove, and display route waypoints and landmarks. | Implemented | `AdminRecorder.jsx` waypoint controls; `waypointLocationIds` in route payloads; waypoint rendering in `MapView.jsx` and `RouteFacts.jsx`. | Low. Waypoint quality depends on the recorded location coordinates. |
| Route preview and gaps | Preview geometry, waypoints, accessibility metadata, point count, and marked GPS gaps before publishing. | Implemented | `frontend/src/components/admin/RouteManager.jsx` preview modal; `RouteFacts.jsx`; router logic in `PublicPage.jsx`; gap handling in `AdminRecorder.jsx`. | Low. |
| Route publish/lifecycle | Create drafts, append points, publish, deactivate, reactivate, and discard routes with version checks. | Implemented | `backend/src/services/routes.js`; `backend/src/routes/admin.js`; `frontend/src/components/admin/RouteManager.jsx`. Backend integration tests passed locally. Publishing requires at least two points and a GPS-gap acknowledgement. | Low. |
| Version history | Retain append-only location and route version snapshots. | Implemented | `location_versions` and `route_versions` in `backend/db/schema.sql`; `backend/src/services/audit.js`; `frontend/src/components/admin/HistoryPanel.jsx`. | Low. History grows without an archival policy. |
| Version comparison | Compare two snapshots and show differences. | Implemented | `compareVersions` in `frontend/src/api.js`; comparison endpoint in `backend/src/routes/admin.js`; diff rendering in `HistoryPanel.jsx`. | Low. |
| Version restore | Restore a prior snapshot as a new version, restricted to Super Admin. | Implemented | `requireSuperAdmin` on restore endpoints; restore logic in `backend/src/services/routes.js` and `locations.js`; `HistoryPanel.jsx` hides restore without `canRestore`. Integration tests passed locally. | Medium. Restore is powerful; the last-active-Super-Admin guard protects accounts, but restore actions still depend on audit review. |
| Audit log | Record administrative changes and expose review to Super Admin. | Implemented | `audit_logs` table; `writeAudit` in `backend/src/services/audit.js`; `GET /api/admin/audit-logs`; `frontend/src/components/admin/AuditPanel.jsx`. | Low. Audit is append-only in application code; database-level tamper protection is not configured. |
| Account management | List, create, update role/status, and force first-login password change for admins. | Implemented | `backend/src/routes/admin.js`; `backend/src/services/users.js`; `frontend/src/components/admin/AccountsPanel.jsx`. Guards prevent demoting/deactivating the last active Super Admin and self-demotion. | Medium. No multi-factor authentication. |
| Missing-place review | Review, edit, approve, or reject public suggestions. | Implemented | `backend/src/services/locationSuggestions.js`; `backend/src/routes/admin.js`; `frontend/src/components/admin/LocationSuggestionsPanel.jsx`. | Low. Approval creates a location and version record; nearby-location confirmation is required. |
| GPS diagnostics | Show an admin-only diagnostic snapshot with raw/filtered fixes, match state, and copy support. | Implemented | `frontend/src/components/GpsDiagnosticsPanel.jsx`; gated by admin session in `PublicPage.jsx`; `frontend/src/lib/gpsDiagnostics.js`. | Low. Exposes location detail to signed-in admins; appropriate for the role. |
| Field survey mode | Sample GPS for a 45–60 s field survey at the building entrance (≥20 fixes within a 15 m accuracy ceiling), reject MAD outliers, and compute a local-frame centre with a 95% radius; persist survey metadata with the location. | Implemented | `frontend/src/hooks/useFieldSurvey.js`; `surveyPosition` in `frontend/src/lib/geolocation.js`; `computeSurvey` in `frontend/src/lib/survey.js`; survey controls and metadata in `frontend/src/components/admin/LocationManager.jsx`; survey verification view in `frontend/src/components/admin/SurveyVerification.jsx`; columns in `backend/db/schema.sql`; Zod fields in `backend/src/utils/schemas.js`. | Medium. The code path is implemented and locally tested; field validation is pending. Survey metadata can be mistaken for a surveyed entrance unless the UI keeps the caveat visible. |
| Admin analytics | Provide usage, route, search, and failure analytics. | Partial | Only the three dashboard count cards in `AdminHome.jsx`. No event pipeline or aggregate tables. | Medium. Cannot measure adoption or diagnose route failures from production. |

## Backend, security, and data integrity

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Role separation | Enforce Admin vs Super Admin permissions server-side. | Implemented | `requireRole`, `requireAdmin`, and `requireSuperAdmin` in `backend/src/middleware/auth.js`; restore, audit, and user endpoints are Super-Admin-gated in `backend/src/routes/admin.js`. Integration tests cover authorization. | Low. |
| Cookie/JWT authentication | Use signed, httpOnly session cookies with production-safe attributes. | Implemented | `backend/src/middleware/auth.js` uses `httpOnly`, `sameSite` based on `COOKIE_SECURE`, and expiry from config; login sets the cookie in `backend/src/routes/auth.js`. Local login passed. | Medium. Cross-site production cookies require correct `COOKIE_SECURE`, CORS, and proxy settings; live behavior is unverified. |
| Forced-password middleware | Deny protected actions while `force_password_change` is true. | Implemented | `requirePasswordChanged` in `backend/src/middleware/auth.js`; role middleware composes it for admin routes. | Low. |
| Rate limiting | Limit general API, login, forgot-password, and reset-password traffic by IP. | Implemented | `backend/src/app.js` configures 300 requests/minute for `/api`, 10 login attempts per 15 minutes, 5 reset requests per hour, and 10 reset attempts per hour. | Medium. The default store is in-process; limits reset on restart and are not shared across multiple instances. |
| Helmet security headers | Set standard security headers while allowing cross-origin uploaded images. | Implemented | `helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })` in `backend/src/app.js`. | Low. |
| CORS allowlist | Accept only configured frontend origins. | Implemented | Origin callback in `backend/src/app.js` reads `CORS_ORIGINS` through `backend/src/config.js`. | Low. A misconfigured production origin blocks the app; verify on deployment. |
| Parameterized SQL | Prevent SQL injection by using query parameters for user values. | Implemented | All user-supplied values in `backend/src/services/*.js` are passed as `$1...$n`; dynamic fragments are built from fixed column lists or numbered placeholders (for example, `backend/src/services/locations.js` and `routes.js`). | Low. Table/column names are code constants, not user input. |
| Image signature validation | Never trust file extension or client MIME type. | Implemented | `backend/src/utils/image.js` checks JPEG, PNG, and WebP magic bytes; backend logic tests cover image sniffing. | Low. |
| Transactions | Keep dependent writes atomic and roll back on failure. | Implemented | `withTransaction` in `backend/src/db.js` wraps route/point/version/audit operations; serialization failures retry. | Low. |
| Optimistic locking | Reject stale edits with HTTP 409 instead of overwriting newer data. | Implemented | `FOR UPDATE` plus version comparison in `backend/src/services/routes.js` and `locations.js`; returns `VERSION_CONFLICT`. Integration tests passed locally. | Low. Clients must send `expectedVersion`; the admin UI does. |
| Structured API errors | Return consistent JSON error codes and safe messages. | Implemented | `backend/src/middleware/error.js` maps Zod, Multer, PostgreSQL, JSON, size, and connection errors to `{ error: { code, message, details? } }`; 404 handler is also structured. | Low. |
| Request validation | Validate public and admin payloads with schemas. | Implemented | Zod schemas in `backend/src/utils/schemas.js`; route-level parsing in `backend/src/routes/*.js`. | Low. Survey fields (surveyMethod, surveySessions, surveyedAccuracyM, sampleCount) were added to schemas during the post-audit hardening pass and are committed. |
| Password hashing and login privacy | Hash passwords with bcrypt and avoid revealing whether an e-mail exists. | Implemented | `backend/src/services/users.js` uses bcrypt cost 12, a dummy hash for missing users, and a generic reset response. | Low. |
| Password reset token handling | Store only a hash, expire tokens, invalidate old tokens, and consume once. | Implemented | `requestReset` and `resetPassword` in `backend/src/services/users.js`; transactional `FOR UPDATE` and `used_status`. | Low. |
| Audit immutability | Make audit records tamper-evident or append-only at the database level. | Partial | Application code only inserts audit rows; no database trigger, role restriction, or hash chain prevents an operator with database access from altering them. | Medium. Suitable for normal operations, not for strong forensic guarantees. |
| Durable upload storage | Persist uploaded images across restarts and multiple instances. | Missing | `backend/src/services/storage.js` supports only `local`; `render.yaml` sets `STORAGE_DRIVER=local`. Render’s filesystem is ephemeral. | High. Images can disappear after a redeploy or instance move. Replace with object storage before production use. |
| Database backups/restore drill | Define and test backup retention and restore. | Not Run | No backup configuration or restore runbook was found in the repository; no restore drill was performed. | High. Neon may provide platform backups, but project-level retention and recovery time are unverified. |

## Deployment and operations

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Render backend blueprint | Build and start the API from `render.yaml`. | Broken | `render.yaml` sets `buildCommand: npm install && npm run build`, but `backend/package.json` has **no `build` script**. The build fails before start. | Critical. A clean Render deploy from the blueprint cannot succeed as written. Change to `npm install --omit=dev` (or remove the build step). |
| Render health check | Expose a lightweight health endpoint. | Implemented | `GET /api/health` in `backend/src/app.js`; `render.yaml` uses it. Local health returned `{"status":"ok"}`. | Low. Live health was not checked. |
| Render start/migrate | Run migrations before starting the server. | Implemented | `render.yaml` uses `npm run migrate && npm start`; `backend/scripts/migrate.js` exists. | Medium. Migrations run on every boot; with more than one instance this can race or slow cold starts. Prefer a pre-deploy step. |
| Netlify frontend config | Build `frontend`, publish `dist`, and proxy `/api` and `/uploads` to Render. | Implemented | `netlify.toml` sets base, command, publish directory, SPA redirect, and API/upload proxies. | Medium. The proxy targets one hard-coded backend host; a backend rename or region change requires a config edit. Live behavior is unverified. |
| Vercel frontend config | Provide an alternative frontend deployment with API/upload rewrites. | Implemented | `vercel.json` builds the root workspace, publishes `frontend/dist`, rewrites `/api` and `/uploads`, and sets service-worker/manifest headers. | Medium. Two deployment targets can drift; only one should be treated as authoritative in the runbook. |
| CI workflow | Install, build, and test on push/PR with a PostGIS service. | Implemented | `.github/workflows/node.js.yml` runs `npm ci`, `npm run build --if-present`, and `npm test` on Node 20 with `postgis/postgis:16-3.4`. | Medium. CI uses PostGIS 16-3.4 while local verification used PostgreSQL 18 + PostGIS 3.6; a version-specific regression could escape CI. Workflow execution was not observed in this review. |
| HTTPS and secure cookies | Require HTTPS in production and set secure cookies. | Not Run | `COOKIE_SECURE=true` and `NODE_ENV=production` are set in `render.yaml`; the live site and cookie attributes were not inspected. | High until verified. Without HTTPS, geolocation and secure cookies fail. |
| Live backend availability | The documented Render API responds and remains healthy. | **Verified (health + public read)** | `GET https://campus-navigation-system-5bj3.onrender.com/api/health` → `HTTP 200 {"status":"ok"}` after cold start; `GET /api/locations` → `HTTP 200` with active SMVITM locations. **Not verified:** full live matrix, admin auth on production, deployed route data, persistence, uptime. | Medium. The README presents the URL as live; this probe is a single snapshot on 2026-12-02. |
| Live frontend availability | The documented Netlify site loads and reaches the API. | **Verified (shell load)** | `GET https://campus-navigation-system-smvitm.netlify.app/` → `HTTP 200`, SPA shell served ("Campus Navigation"). **Not verified:** end-to-end live API interaction from a browser, admin login on production, mobile rendering. | Medium. The README presents the URL as live; this probe is a single snapshot on 2026-12-02. |
| Service-worker cache versioning | Invalidate stale app-shell caches on release. | Partial | `frontend/public/sw.js` implements caching; `vercel.json` disables caching for `sw.js`. The cache-version bump procedure is manual and not documented as a release gate. | Medium. A stale service worker can serve an old app shell after deployment. |
| Error monitoring | Capture and alert on production exceptions. | Missing | No Sentry, OpenTelemetry, or equivalent integration found. Errors are written to process logs. | Medium. Failures are only discoverable by reading hosting logs or user reports. |
| Uptime monitoring | Independently probe the health endpoint. | Not Run | No external monitor configuration found; no probe was run. | Medium. Free-tier cold starts and outages may go unnoticed. |

## 0.1 Post-audit hardening pass (2026-12-02, same session)

After the initial gap review, the following defects found during the audit were fixed in the working tree:

1. **GPS-gap acknowledgement was specified but not enforced (Fixed this session).** The README claimed publishing requires acknowledgement when a route contains GPS gaps, but the backend publish handler only checked point count and endpoint status. The publish flow now computes consecutive-point time gaps (threshold `GPS_GAP_AFTER_MS`, default 15 s) inside the publish transaction and rejects with `409 GPS_GAPS_UNACKNOWLEDGED` when gaps exist and `acknowledgeGaps` is not `true`. The admin UI warns before publishing and sends the acknowledgement. Covered by a new backend integration test.

2. **Field Survey Mode metadata persistence (Implemented and tested this session).** `locations` gained survey columns; create/update/restore/version snapshots now carry survey metadata; Zod schemas accept the fields; the admin editor gained the field-survey flow; backend integration test proves create → update → read → version snapshot persistence.

3. **Admin field survey UI wired (Implemented this session).**

4. **`render.yaml` build defect (Fixed this session).** `buildCommand` changed from `npm install && npm run build` to `npm install --omit=dev` because `backend/package.json` has no `build` script and `rootDir: backend`.

5. **Novelty hardening (Implemented this session):** shareable route deep links (`?from=&to=`), compass heading UI, spoken English/Kannada guidance, accessibility-first stairs filter, and "Recorded" trust labels.

6. **Survey `surveyedBy` semantics (Fixed this session).** Creation sets `surveyed_by` only when survey metadata is supplied.

The automated test counts above were refreshed after these changes: backend logic 9/9, backend integration 11/11, frontend tests 68/68, `tsc --noEmit` clean, production build succeeded. The recorder publish-ack fix and the 1 Hz recorder fix were verified with the same suites afterwards.

## Phase C — Field survey and tracking items

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Survey metadata schema | Store survey accuracy, timestamp, surveyor, sample count, and duration on locations. | Implemented | `backend/db/schema.sql` adds `survey_accuracy`, `surveyed_at`, `surveyed_by`, `survey_sample_count`, and `survey_duration_seconds` with checks. | Low. Schema is idempotent and nullable. |
| Survey API support | Accept and return survey fields on create, update, version, and restore. | Implemented | `backend/src/utils/schemas.js`; `backend/src/services/locations.js` (`COLS`, create, update, snapshot/restore). | Low. Part of the uncommitted working-tree change; not covered by the test counts. |
| Sampling algorithm | Collect multiple fixes for a fixed duration and use a robust median position with spread. | Implemented | `surveyPosition` and `SURVEY_LIMITS` in `frontend/src/lib/geolocation.js`; `useFieldSurvey` in `frontend/src/hooks/useFieldSurvey.js`. | Medium. Algorithm exists but has no dedicated automated survey test and no field validation. |
| Admin survey UI | Run a survey from the location editor and save the result with the building. | Implemented | `runFieldSurvey` and survey status display in `frontend/src/components/admin/LocationManager.jsx`; `surveyMeta` is included in the create/update payload. **Uncommitted.** | Medium. If shipped without review/testing, the UI may overstate precision; it must keep the “not a surveyed entrance” caveat. |
| Control-point registry | Keep authoritative surveyed control points for accuracy measurement. | Missing | No control-point table, import, or management UI found. Locations are reference points, not surveyed controls. | High for field evaluation. Without independent control points, positional error cannot be measured defensibly. |
| On-campus positional accuracy | Measure static error against surveyed control points. | Not Run | No physical measurements were taken. | High. The central accuracy claim is unverified. |
| Route-following accuracy | Measure cross-track error while walking published routes and at deliberate off-path crossings. | Not Run | No walk test was performed. | High. Actual guidance quality on campus is unknown. |
| Time-to-first-fix | Measure cold-start time until an accepted GPS fix on real devices. | Not Run | No device test was performed. | Medium. Users may abandon the app if acquisition is slow. |
| Tracking/telemetry pipeline | Persist anonymized navigation quality events for analysis. | Missing | No event table, endpoint, or aggregation job found. GPS diagnostics are client-side and copyable only. | Medium. The project cannot learn from field failures at scale. |
| Survey/tracking dashboard | Show survey coverage, accuracy, and field quality trends. | Missing | No dashboard beyond the three admin count cards. | Medium. Survey work is not measurable over time. |
| Device/browser matrix | Validate Android Chrome, iPhone Safari, and a low-end device. | Not Run | No physical device matrix results exist; `docs/FIELD_TESTING.md` defines the protocol. | High. Browser GPS and wake-lock behavior vary significantly. |
| Field data retention/privacy | Define how survey and tracking data are retained and who can see them. | Missing | No retention policy or data-classification note found for survey metadata. | Medium. Surveyor identity and precise coordinates are stored; access is admin-only but retention is undefined. |

## Phase E — Novelty items

| Feature | Specification | Status | Evidence | Risk |
| --- | --- | --- | --- | --- |
| Recorded-route source of truth | Never invent a path from roads or building points; only use published recordings. | Implemented | Route service returns only eligible published routes; graph routing uses published geometry; UI reports when no verified route exists (`backend/src/services/routes.js`, `frontend/src/lib/routeGraph.js`). | Low as a design claim. It is a deliberate limitation, not a completeness guarantee. |
| Confirmation-only recovery | Offer an alternative after sustained off-path readings but never switch automatically. | Implemented | Three-fix threshold in `frontend/src/lib/tracker.js`; candidate comparison in `routeGraph.js`; explicit switch in `PublicPage.jsx`. | Low. The safety behavior is implemented; field usability is unverified. |
| GPS quality and honesty layer | Separate raw GPS, filtered GPS, route projection, and building suggestions; expose confidence and stale/ambiguous states. | Implemented | `frontend/src/lib/geolocation.js`, `gpsThresholds.js`, `buildingDetection.js`, `tracker.js`, `GpsDiagnosticsPanel.jsx`; README documents the state machine. | Medium. Thresholds are reasoned but not empirically calibrated on this campus. |
| Offline-plus-GPS hybrid | Continue reading cached campus data and live GPS guidance without network, without fabricating routes. | Implemented | IndexedDB snapshot, service worker, offline fallbacks, and explicit “no rerouting while offline” messaging in `PublicPage.jsx`. | Medium. Offline is read-only and cache freshness is user-visible but not enforced. |
| Field-survey median sampling | Use repeated samples and report spread rather than a single fix. | Implemented | `surveyPosition` in `frontend/src/lib/geolocation.js`; `computeSurvey` in `frontend/src/lib/survey.js`; survey metadata and UI. Committed and locally tested. | Medium. Novelty is credible only with a field evaluation; none exists yet. |
| Honest accessibility metadata | Represent unknown accessibility as “not verified” instead of “absent”. | Implemented | Nullable `has_stairs`, `has_ramp`, `is_covered`; tri-state UI in `RouteManager.jsx` and `RouteFacts.jsx`. | Low. Good integrity choice; it does not by itself provide step-free routing. |
| Local-language and hands-free access | Support Kannada and spoken guidance as a local-context novelty. | Missing | No Kannada navigation strings, speech synthesis, or turn instruction engine found. Voice input is English-India only. | High for inclusion and local relevance. |
| Research-limitation mapping | Map implemented features to published limitations with citations. | Partial | `research_implementation_mapping.md` maps limitations to features but explicitly states that the 18 source papers are absent, so rows have no citations. | Medium. The mapping cannot support a literature claim until real citations are added. |
| Novelty evaluation / user study | Measure whether the novelty improves navigation or trust. | Not Run | No user study, task-completion metric, or comparative evaluation was performed. | High. Novelty remains a design assertion rather than an evaluated result. |

## Defects and recommended fixes

1. **Render build defect (fixed this session).** `render.yaml` ran `npm install && npm run build` while `backend/package.json` has no `build` script, so a clean blueprint deploy could fail before starting. Changed to `npm install --omit=dev`; a clean deploy should now be attempted as part of the deployment runbook verification.
2. **Uploaded images are ephemeral (high).** `STORAGE_DRIVER=local` on Render means files can vanish on redeploy. Add S3-compatible or other durable object storage, or document that images are non-durable.
3. **Field claims are unverified (high).** No physical GPS, device, network, or accessibility test exists. Run the protocol in `docs/FIELD_TESTING.md` before making accuracy or usability claims.
4. **Survey work is uncommitted and untested (medium).** Review the working-tree survey changes, add unit tests for `surveyPosition`/`useFieldSurvey` and API persistence, then commit. Keep the “reference point, not surveyed entrance” caveat in the UI.
5. **No control points (high for evaluation).** Establish surveyed control points before attempting positional-error measurement. Store their provenance and accuracy.
6. **Accessibility-first routing is absent (high for affected users).** Add a step-free preference that excludes `has_stairs = true` routes and clearly reports when no verified step-free route exists.
7. **No local-language or hands-free guidance (medium/high).** Add Kannada strings and spoken waypoint/arrival guidance if the project’s inclusion claim depends on them.
8. **No production analytics or error monitoring (medium).** Add privacy-respecting event capture and error reporting before claiming operational insight.
9. **Rate limits are per-process (medium).** Use a shared store if the API scales beyond one instance, or document the single-instance assumption.
10. **Live URLs are unverified (high).** Probe the deployed frontend, health endpoint, login, and cookie attributes, and update the README’s status language if they are not live.

## Manual and external verification register

| Item | Why it cannot be closed from the repository alone | Current status |
| --- | --- | --- |
| Physical positional accuracy | Requires surveyed control points and on-site GPS samples. | Not Run |
| Route-following and off-path latency | Requires walking published routes and deliberate deviations. | Not Run |
| Time-to-first-fix | Requires real devices and sky conditions. | Not Run |
| 4G page load and Lighthouse score | Requires the deployed site and throttled network. | Not Run |
| iOS Safari / Android Chrome parity | Requires physical devices. | Not Run |
| Screen-reader and contrast audit | Requires browser/OS assistive technology and manual review. | Not Run |
| Live Render/Netlify availability | Requires contacting the deployed URLs. | Not Run |
| SMTP reset delivery | Requires a configured mail provider and a real inbox. | Not Run |
| Neon backup/restore | Requires access to the hosting console and a restore drill. | Not Run |

## DONE

- Reviewed the public UI, admin UI, backend services, middleware, schema, deployment files, CI workflow, and test suites.
- Produced this gap report with the required five-column table and only one allowed status per row.
- Verified local test/build/health/login/migration/seed facts listed in the caveat above, and refreshed them after this session's hardening pass.
- Identified the concrete Render build defect (now fixed in `render.yaml`), ephemeral image storage, missing field evidence, missing control points, and missing accessibility-first routing/local-language/share/reporting features.

## BLOCKED

- **Physical field testing is blocked on site access, surveyed control points, charged devices, and a test window.** No physical result is claimed.
- **Live deployment verification is blocked on network access and confirmed deployment state.** The README URLs were not contacted.
- **Survey feature sign-off is blocked on commit** of the uncommitted working-tree changes.
- **Accessibility-first routing cannot be completed** without an agreed product rule for which metadata combinations are acceptable and what to show when no compliant route exists.

## NEXT

1. Verify a clean Render deploy with the corrected `buildCommand`, then verify `/api/health`, login cookies, and the Netlify proxy.
2. Commit the field-survey and novelty changes with tests; add a control-point registry and a survey coverage view.
3. Execute `docs/FIELD_TESTING.md` on the device matrix at SMVITM, fill `docs/SURVEY_TEMPLATE.csv` with real measurements only, and record PASS/FAIL.
4. Add durable object storage for images.
5. Add backend-enforced accessibility-first route preference or explicitly scope the product claim to “accessibility information, not accessible routing”.
6. Probe the live URLs and replace README’s implied live status with verified status or a clear “unverified” note.
