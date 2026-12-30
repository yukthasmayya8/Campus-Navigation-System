# SMVITM Campus Navigation System

A full-stack campus wayfinding application for **Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka**. Visitors can explore campus locations and navigate published walking routes; authorized administrators can maintain location data and record, review, and publish routes.

[![React](https://img.shields.io/badge/React-18-61DAFB?logo=react&logoColor=20232A)](https://react.dev/) [![Node.js](https://img.shields.io/badge/Node.js-18%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/) [![Express](https://img.shields.io/badge/Express-4-000000?logo=express&logoColor=white)](https://expressjs.com/) [![PostgreSQL](https://img.shields.io/badge/PostgreSQL-PostGIS-4169E1?logo=postgresql&logoColor=white)](https://www.postgresql.org/) [![Leaflet](https://img.shields.io/badge/Maps-Leaflet-199900?logo=leaflet&logoColor=white)](https://leafletjs.com/)

[![Frontend](https://img.shields.io/badge/Frontend-Netlify-00C7B7?logo=netlify&logoColor=white)](https://campus-navigation-system-smvitm.netlify.app) [![Backend](https://img.shields.io/badge/Backend-Render-46E3B7?logo=render&logoColor=111111)](https://campus-navigation-system-5bj3.onrender.com/api/health) [![Database](https://img.shields.io/badge/Database-Neon-00E599?logo=neon&logoColor=111111)](https://neon.tech/)

**Live application:** [campus-navigation-system-smvitm.netlify.app](https://campus-navigation-system-smvitm.netlify.app) · **API health:** [campus-navigation-system-5bj3.onrender.com/api/health](https://campus-navigation-system-5bj3.onrender.com/api/health) · **Version:** 2.0.0

> **Route integrity:** Directions use published walking-route recordings and connected paths in that verified network. The application does not invent a route when no usable recorded path connects the selected locations.

## Contents

- [Overview](#overview)
- [Capabilities](#capabilities)
- [Routing and navigation algorithms](#routing-and-navigation-algorithms)
- [Architecture and data model](#architecture-and-data-model)
- [Technology stack](#technology-stack)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Commands, tests, and build](#commands-tests-and-build)
- [API overview](#api-overview)
- [Deployment](#deployment)
- [Current scope](#current-scope)
- [Documentation](#documentation)
- [Project team](#project-team)
- [License](#license)

## Overview

The public application helps students and visitors find campus locations, compare walking routes, and navigate with live GPS feedback. The administration tools let authorized staff maintain location data, record and publish walking paths, review suggestions and reports, and manage accounts.

The system stores locations, route metadata and geometry, waypoints, user accounts, version history, and audit records in PostgreSQL. Public navigation uses active locations and published paths; drafts remain in the admin workflow.

## Capabilities

### Find places and plan a route

- Browse an interactive campus map and searchable building directory, with location details, categories, and photos.
- Search active locations by name or find nearby locations using device coordinates.
- Switch between the available map views, inspect location details, and share a planned trip using `?from=<location-id>&to=<location-id>` URL parameters.
- Compare published route options (including connected network paths when available) and choose preferences such as avoid stairs, prefer covered, or prefer ramp (when attributes are verified).
- View route distance, waypoints, GPS recording gaps, and recorded accessibility details.
- Plan a route through connected published recordings when no direct recording is available. One-way recordings are not reversed.
- Submit a missing-place suggestion or a location/GPS issue report for administrator review.

### Navigate with GPS

- Follow a selected route with live position, route progress, remaining distance, and landmark/turn guidance in a compact navigation panel.
- Validate and filter GPS fixes, then match the current position to recorded route geometry to reduce the effect of stale, inaccurate, or noisy readings.
- Receive off-route and arrival feedback, with recenter/back-to-path actions. When another verified route is available, the app offers it for confirmation rather than switching automatically.
- Start from a selected campus location or, when a route can be connected to the recorded network, from the current GPS position.
- Use optional heading-up map mode, compass heading, and spoken guidance (English/Kannada, adjustable speed) when supported by the browser and device. Imminent turn cues can use vibration on supported devices.

### Administer campus data

- Manage locations, descriptions, categories, coordinates, images, activation status, and landmarks.
- Capture and review location coordinates with GPS assistance, inspect fix quality, and use manual or map positioning when needed.
- Record walking paths using device GPS or route-point uploads; add named waypoints and maintain route directionality, notes, and accessibility fields.
- Inspect route geometry and walking-network connectivity. Publishing requires a usable recording and active endpoint/waypoint locations; long GPS recording gaps require explicit acknowledgement.
- Review, edit, approve, or reject public location suggestions and inspect user-submitted issue reports.
- Access location and route version history, audit history, and Trash workflows according to account role. Super Admin permissions are required for sensitive actions such as restoring snapshots or permanently purging deleted records.
- Manage Admin and Super Admin accounts. New accounts can require a password change at first sign-in; password-reset email delivery requires SMTP configuration.
- Use GPS diagnostics and field-survey tools to assess location quality and compare independent surveys.

### Offline access

The production service worker caches the application shell and map tiles as they are viewed. The app can synchronize active locations and published route recordings into IndexedDB using the offline snapshot endpoint. Previously synchronized public data can then be browsed when disconnected, and GPS tracking can continue on a route already available to the client.

Offline mode is read-only: authentication, administration, edits, uploads, issue synchronization, route updates, and server-side rerouting require a network connection. Map tiles are cached only when viewed; the application does not bulk-download the campus map.

## Routing and navigation algorithms

### Algorithms at a glance

| Algorithm | Where it is used | Implementation |
| --- | --- | --- |
| Haversine distance | Graph edge weights and client-side GPS/place distance calculations | Computes great-circle distance between latitude/longitude coordinates using Earth radius `R = 6,371,008.8 m`; server-side spatial queries use PostGIS geography operations. |
| Local metric projection | GPS filtering and point-to-route projection | Converts campus-scale coordinates to a local equirectangular frame so segment projections and filter state use metres. |
| Walking graph + Dijkstra | Online and cached route planning | Converts published recordings into directed edges and minimizes total edge distance; edge direction follows the route's `one_way` or `bidirectional` setting. |
| Constant-velocity Kalman filter | Live GPS tracking | Estimates position and velocity in the local metric frame; browser accuracy contributes measurement variance, while stale, inaccurate, and implausible fixes are rejected or held for consensus. |
| Point-to-segment projection + hysteresis | Route map matching and progress | Projects each filtered fix onto candidate route segments, prefers a stable nearby segment, and keeps progress monotonic as GPS readings fluctuate. |
| Ray-casting point-in-polygon | Building detection when a boundary is supplied | Tests a GPS point against explicitly provided polygon rings. Without a boundary, candidate places are ranked by Haversine distance to their reference points. |
| Median absolute deviation (MAD) + inverse-variance weighting | Entrance-coordinate survey | Rejects coordinate outliers, then combines retained observations with weights derived from reported GPS accuracy. |

For two coordinates in radians, the Haversine distance is:

```text
a = sin²(Δφ / 2) + cos(φ1) · cos(φ2) · sin²(Δλ / 2)
d = 2R · asin(√a)
```

For a route graph `G = (V, E)` with edge distances `w(e)`, route planning minimizes `Σ w(e)` over directed paths from the source node to the destination node. GPS matching is separate from route planning: it projects the filtered device position onto the selected route geometry to estimate the nearest segment and cumulative progress.

### Navigation lifecycle

The public navigation flow uses the published route geometry as its source of truth:

1. **Choose a start and destination.** A user selects campus locations or requests a route from their current position. A nearby-building suggestion is not automatically substituted for a manually selected start.
2. **Load eligible paths.** For building-to-building requests, the client calls `GET /api/routes?from=<id>&to=<id>` (optional preference params: `avoidStairs`, `preferCovered`, `preferRamp`). The server returns matching active, published recordings and a graph-computed path when the published network connects the locations. Reverse traversal is allowed only for bidirectional recordings.
3. **Select the path.** Direct recordings are offered as alternatives. If there is no direct recording but the published graph connects the endpoints, the graph path is shown. If neither source yields a valid path, navigation cannot start with a fabricated route.
4. **Acquire live fixes.** The browser Geolocation API supplies coordinates, accuracy, heading, speed, and timestamps. GPS requires HTTPS on real devices; localhost is allowed. GPS quality is shown separately from route status.
5. **Validate and filter each fix.** The navigation filter rejects invalid coordinates, fixes older than **10 seconds**, fixes with reported accuracy worse than **30 metres**, and out-of-order timestamps. Accepted coordinates are converted to a local metric frame and smoothed with a constant-velocity Kalman filter; reported accuracy supplies the measurement-noise estimate.
6. **Match the fix to the route.** The filtered position is projected onto recorded line segments. The closest plausible segment is selected, with a **5-metre segment-switch margin** to prevent small GPS fluctuations from switching the match. The projected point supports map matching and progress only; it does not replace the device's GPS coordinate or alter saved route geometry.
7. **Update guidance and state.** Progress and remaining distance are measured along the recorded geometry. The interface can show the next waypoint, distance, GPS confidence, off-route status, and arrival status. Optional speech and compass guidance use browser/device capabilities.

When navigating from a current GPS position rather than a selected start building, the client must find a recorded route that begins close enough to that position. The graph helper can project the position onto a walking edge and insert a temporary node into a copy of the graph; this does not mutate the shared graph or create new persisted route data. If a distinct verified alternative is found after leaving the selected path, it is offered to the user for confirmation. The active route is never silently replaced.

### Walking graph construction

The backend builds a directed weighted graph from active, published route recordings:

1. Consecutive recorded GPS points form walkable directed edges. Their weights use the **Haversine formula** (surface distance), and their coordinates are retained as route geometry.
2. Points within **6 metres** are merged into a graph node so nearby recordings can connect. Route endpoints and named waypoints associate location IDs with graph nodes.
3. If an endpoint has no exact graph anchor, its nearest graph node must be within `GRAPH_MAX_SNAP_M` (default **40 metres**). Otherwise, the graph route is unavailable; the service does not bridge the gap.
4. Bidirectional recordings contribute edges in both directions; `one_way` recordings contribute only forward edges.
5. **Dijkstra's shortest-path algorithm**, weighted by metres, finds a minimum-distance path through the connected graph. The backend reconstructs the ordered edges and geometry for the response.

The public planner returns direct recorded alternatives and, when available, a graph-computed path. The graph path is used when the published network connects the selected locations but no direct recorded route is available. If there is no usable connection, the API reports that a route is unavailable rather than deriving one from road maps or building coordinates.

The client also contains a `kShortestPaths` helper that explores alternate paths by iteratively removing edges and rerunning Dijkstra. It is not used by the public backend route endpoint. That endpoint returns one graph shortest path alongside any eligible directly recorded alternatives.

Gaps between separated GPS recordings are not rendered or treated as traversable edges, and their distance is not included in route totals. The default recording-gap threshold is **15 seconds** (`GPS_GAP_AFTER_MS`); publication requires an administrator to acknowledge detected gaps.

### GPS filtering, map matching, and arrival

- **Coordinate and distance calculations:** Route-edge lengths and point-to-route distances use the Haversine formula. For local point-to-segment projection and filtering, latitude/longitude is mapped to a campus-scale tangent/equirectangular metric frame.
- **Position filtering:** The constant-velocity Kalman filter predicts position and velocity between fixes, then updates the estimate using reported GPS accuracy as measurement variance. A sudden implied speed above **4 m/s** is treated as a possible jump; the new position is accepted only after **3 consecutive fixes** agree within a tolerance based on GPS accuracy. Stationary drift is damped.
- **Map matching and progress:** Each accepted position is projected onto route segments and the nearest plausible projection is considered. Segment-switch hysteresis avoids switching for small distance differences. Progress is monotonic, with a **3-metre** progress hysteresis, so a noisy fix does not move the navigation indicator backwards. Remaining distance is computed along the route, not as a straight line to the destination.
- **Off-route feedback:** The distance threshold is `max(30 m, 2 × reported accuracy)`. At least **3 consecutive qualifying fixes** are required. Fixes with reported accuracy worse than **25 metres** are marked weak and cannot trigger an off-route claim. The warning clears after **2 consecutive** clearly on-route fixes.
- **Arrival feedback:** A fix must be on the final recorded segment, close enough to the route endpoint and within `max(15 m, reported accuracy)` of the route. When destination entrance coordinates are available, proximity to those coordinates is checked too. **2 consecutive qualifying fixes** are required before arrival is announced.
- **Landmarks and heading:** The next waypoint is selected from the ordered route waypoints ahead of current progress. While moving faster than **1 m/s**, GPS course-over-ground is preferred for heading; otherwise, device orientation is used when available. If neither source is trustworthy, no heading indicator is asserted.

Client thresholds are centralized in `frontend/src/lib/gpsThresholds.js`; server-side route-recording gap and graph-snap settings are described in [`backend/.env.example`](backend/.env.example).

### Building detection and field surveys

When building-boundary geometry is supplied, the client uses a **ray-casting point-in-polygon test** to match a fix to a boundary. Otherwise, it ranks candidate locations by Haversine distance from their reference coordinates. Detection filters stale or low-quality fixes, treats nearby candidates as ambiguous when their distance lead is within GPS uncertainty, and requires **3 consistent fixes** plus sufficient distance improvement before switching candidates. A detected building does not silently change the selected navigation start.

The field-survey workflow collects GPS samples for **45–60 seconds**, accepts reported accuracy of **15 metres or better**, and requires at least **20 samples**. The survey calculation uses a local metric frame, coordinate-wise median absolute deviation (MAD) to reject outliers, then inverse-variance weighted averaging. The result records the 95th-percentile radius of retained samples, sample count, rejected count, survey method, and capture time. Two independent sessions more than **8 metres** apart are flagged for a follow-up survey. See [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) for the on-campus validation checklist.

## Architecture and data model

```text
React + Leaflet web application
           │ HTTPS / REST (HTTP-only session cookie)
           ▼
Node.js + Express API
  ├─ Public locations, routes, suggestions, and offline snapshot
  ├─ Authentication and role-protected admin workflows
  └─ Location, route, account, version, audit, and image services
           │ PostgreSQL protocol
           ▼
PostgreSQL + PostGIS
  ├─ Locations and location suggestions
  ├─ Routes, recorded points, and waypoints
  └─ Users, version snapshots, and audit history
```

The frontend is a Vite-built React single-page application; Leaflet renders maps and recorded path geometry. The shared frontend API client sends credentials with requests, normalizes API errors, and provides offline fallbacks for public reads. The Express API validates requests, enforces roles, and performs database operations. PostgreSQL is the system of record. PostGIS supports geography queries and spatial indexes; `pg_trgm` supports indexed text similarity search. Database setup is managed by the repeatable schema migration in `backend/db/schema.sql`.

### Recent updates (this branch)

- **Live navigation route fix**: Fixed a Start Navigation click-handler bug that passed the click event as the route object, which could clear the selected route and show ?No walkable route geometry is available for this route?. Navigation now resolves the real selected route and keeps its geometry through preview ? navigation ? tracker ? map.
- **Turn-by-turn guidance (geometry-based)**: Navigation shows next-instruction cues (continue/turn/arrive), distance to next turn, next landmark/destination, remaining distance/ETA, and GPS status. Turn cues are computed from actual route geometry; spoken guidance supports English/Kannada with adjustable speed, and imminent cues can trigger vibration on supported devices.
- **Multi-route suggestions + preferences**: Public route API supports preference params (`avoidStairs`, `preferCovered`, `preferRamp`). The planner shows multiple route options (recorded alternatives and connected network path when available) and lets users pick a preferred option.
- **Navigation UI improvements**: Compact navigation panel (less map coverage), collapsible details, clearer off-route warning with Recenter/Back-to-path actions, and a clearer arrival screen with report/feedback action.
- **Heading-up mode**: Optional heading-up map mode rotates the map with travel direction when a trustworthy heading is available (GPS course/compass).
- **Route visibility during navigation**: Selected route remains visible; remaining route is highlighted while travelled portion is faded. Map fits to route on start; current-position marker is more prominent.
- **Offline fallback hardening**: Public route/location lookups fall back to cached IndexedDB snapshot data when offline; graph/route fallback shapes are handled more defensively.
- **Admin recorder waypoint persistence**: Landmarks added during recording are saved as locations and persisted as route waypoints on the draft route (publish still required for public/graph routing).
- **Location issue reporting**: Public users can submit location/GPS issue reports (queued offline when needed); admins can triage reports in the dashboard.

- **Automatic location detection + nearest start**: Public planner auto-detects GPS location (including outside campus) and auto-selects nearest building as start in auto mode (no GPS snapping; manual start still respected).
- **All route alternatives shown**: Route planner shows available recorded alternatives (and distinct connected graph alternatives when needed) instead of only one shortest route; users can select preferred route.
- **Near/Medium/Far route labeling**: Routes are color-labeled by relative distance (Near/Medium/Far) with route name coloring and distance/time shown for options.
- **Duplicate/redundant route cleanup**: Duplicate route options are filtered; reversed/covered labels removed from route option display to reduce confusion.
- **2 connected graph alternatives (circular paths)**: Backend graph routing can return up to 2 distinct connected alternatives when the recorded graph contains another side/path.
- **Off-route correction using recorded routes**: Sustained wrong-direction/off-route detection triggers warning and recalculates/corrects using recorded/connected routes from current GPS position to destination (no invented paths).
- **Live navigation panel collapse**: Navigation panel can be minimized/collapsed and restored to show more map during live navigation.

---

### Data model

| Entity | Stored data and purpose |
| --- | --- |
| `locations` | Named campus places, latitude/longitude, generated PostGIS geography point, category, image URL, active state, version, and field-survey metadata. |
| `routes` | Source and destination locations, directionality, accessibility attributes, draft/active/inactive state, and version. |
| `route_points` | Ordered latitude/longitude samples for route geometry, with optional accuracy and recording timestamp. A unique `(route_id, sequence_number)` constraint makes point order explicit. |
| `route_waypoints` | Ordered references from a route to named campus locations. |
| `location_suggestions`, `location_issue_reports` | Public-submitted places and GPS/location reports with review state and administrator notes. Issue reports use a unique client report ID to make retry safe. |
| `users`, `roles`, `password_reset_tokens` | Admin and Super Admin accounts, role assignments, password hashes, and expiring reset-token hashes. |
| `location_versions`, `route_versions`, `audit_logs` | JSONB snapshots, version history, and administrator action records for changes and recovery workflows. |

Spatial columns use SRID 4326 geography points. GiST indexes support spatial lookups, and a GIN trigram index on normalized location names supports fuzzy name matching. Route length is calculated over geography; the navigation graph retains the ordered recorded points used to construct each edge.

Important integrity controls include:

- JWT sessions are stored in HTTP-only cookies, with Admin and Super Admin permissions checked by the API.
- Mutating admin operations use optimistic version checks to reject stale edits. Version and audit writes are grouped with the related database changes in transactions.
- Route point batches are idempotent by sequence number, allowing safe retry of a recording upload.
- Public planning reads active locations and published route geometry; draft routes remain in the admin workflow.
- Route publication requires at least two recorded points and active endpoints/waypoints. Recording-time gaps over `GPS_GAP_AFTER_MS` are returned to the administrator and must be explicitly acknowledged.

### Request and data flow

```text
Browser
  ├─ Public reads ──> Express public routes ──> location/route services ──> PostgreSQL + PostGIS
  ├─ Admin writes ──> cookie/JWT + role checks ──> versioned transaction ──> audit/version records
  └─ Offline reads ─> IndexedDB snapshot; route fallback builds a client graph from cached recordings
```

For an online route request, the API loads only eligible published route data, checks direct recordings and graph connectivity, and returns route geometry and distance. If the network is unavailable, the client can use the offline snapshot: it first checks cached direct recordings, then builds a graph from cached routes and runs Dijkstra when both locations can be attached to that graph. It returns no route when the cached graph cannot connect them.

### Technology stack

| Area | Implementation |
| --- | --- |
| Frontend | React 18, Vite, React Router |
| Maps | Leaflet, OpenStreetMap tiles, optional satellite and bundled campus imagery |
| Backend | Node.js 18+, Express |
| Database | PostgreSQL, PostGIS, and `pg_trgm` |
| Authentication | JWT, HTTP-only cookies, `bcryptjs`, role-based authorization |
| Validation and protection | Zod, Helmet, CORS, `express-rate-limit` |
| Offline support | Service worker, IndexedDB, cached map tiles |
| Testing | Node.js built-in test runner; PostGIS-backed integration tests |
| Hosting | Netlify frontend, Render API, Neon database |

### Implementation map

| Responsibility | Main implementation |
| --- | --- |
| React routes and public navigation screen | `frontend/src/App.tsx`, `frontend/src/pages/PublicPage.jsx` |
| API client and offline-aware public reads | `frontend/src/api.js` |
| GPS filtering and navigation state | `frontend/src/lib/positionFilter.js`, `frontend/src/lib/tracker.js`, `frontend/src/lib/gpsThresholds.js` |
| Client graph and geometry algorithms | `frontend/src/lib/routeGraph.js`, `frontend/src/lib/geo.js`, `frontend/src/lib/routeLogic.js` |
| Building detection and survey statistics | `frontend/src/lib/buildingDetection.js`, `frontend/src/lib/survey.js` |
| HTTP routes and middleware | `backend/src/routes/`, `backend/src/middleware/`, `backend/src/app.js` |
| Route graph, route lifecycle, and audit/version services | `backend/src/services/walkingGraph.js`, `backend/src/services/routes.js`, `backend/src/services/audit.js` |
| Database schema and migration | `backend/db/schema.sql`, `backend/scripts/migrate.js` |

## Local setup

### Prerequisites

- Node.js **18 or newer** and npm
- PostgreSQL with PostGIS, or Docker Compose
- A modern browser; geolocation and service-worker features require HTTPS or `localhost`

### 1. Install dependencies and start the database

From the repository root:

```bash
npm install
docker compose up -d db
```

The Compose service exposes PostgreSQL at `localhost:5432` with database `campus_nav`, username `postgres`, and password `postgres`.

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Update `backend/.env` with a private `JWT_SECRET` of at least 32 characters. To provision the initial Super Admin on an empty database, set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` as well; the password must be at least 10 characters and must be changed on first sign-in. Never commit `.env` files or real credentials.

### 3. Migrate the database and start the API

```bash
npm run migrate
npm run dev:backend
```

The migration applies `backend/db/schema.sql`. It seeds baseline campus data only when the locations table is empty, so existing data is not overwritten. Check the API at [http://localhost:4000/api/health](http://localhost:4000/api/health).

### 4. Start the frontend

In a second terminal, from the repository root:

```bash
npm run dev
```

Open [http://localhost:5173](http://localhost:5173). The Vite development server proxies `/api` and `/uploads` to the local backend. The admin sign-in page is at `/admin/login`.

The complete environment-variable reference is in [`backend/.env.example`](backend/.env.example). For local setup, GPS testing, and troubleshooting, see [`RUNNING.md`](RUNNING.md).

## Environment variables

The backend loads configuration from `backend/.env` during local development. At minimum, configure a PostGIS-enabled database and a private JWT secret. Production deployments should also use HTTPS, set secure cookies, allow only trusted frontend origins, and keep credentials in the hosting provider's secret manager.

| Variable | Required / default | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Required | PostgreSQL connection string for a PostGIS-enabled database. |
| `DATABASE_SSL` | Optional; `false` | Enable TLS when required by the database host. |
| `JWT_SECRET` | Required; 32+ characters | Secret used to sign and verify session tokens. Generate a unique value for each environment. |
| `JWT_EXPIRES_IN` | Optional; `8h` | Session token lifetime. |
| `CORS_ORIGINS` | Optional; local Vite origin | Comma-separated list of trusted browser origins. |
| `COOKIE_SECURE` | Production defaults to `true` | Set `true` when serving the application over HTTPS. |
| `SUPERADMIN_EMAIL`, `SUPERADMIN_PASSWORD` | Optional | Provision the first Super Admin. New accounts are required to change the initial password. |
| `GRAPH_MAX_SNAP_M` | Optional; `40` metres | Maximum distance to connect an unanchored location to recorded walking geometry. |
| `GPS_GAP_AFTER_MS` | Optional; `15000` ms | Recording gap above which route publication requires acknowledgement. |
| `TRASH_RETENTION_DAYS` | Optional; `30` days | Restorable retention period for soft-deleted records. |
| `STORAGE_DRIVER`, `UPLOAD_DIR` | Optional; `local`, `uploads` | Current image storage driver and local upload directory. |
| `SMTP_URL`, `MAIL_FROM`, `FRONTEND_URL` | Optional | Email transport and reset-link settings for password recovery. |

Other supported settings, including upload limits, duplicate-location radius, API port, and rate limits, are listed in [`backend/.env.example`](backend/.env.example). The frontend can be configured with `VITE_API_URL` when it needs to call an API on a different origin; the default local Vite configuration proxies `/api` and `/uploads`.

## Commands, tests, and build

Run these commands from the repository root:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start the frontend development server |
| `npm run dev:backend` | Start the API in watch mode |
| `npm run migrate` | Apply the database schema and seed baseline data when appropriate |
| `npm test` | Run frontend and backend tests |
| `npm run build` | Build the frontend for production |

Backend integration tests require an isolated PostGIS database configured with `TEST_DATABASE_URL`. These tests perform database setup and cleanup; do not point the variable at a database containing data you need to keep. See [`RUNNING.md`](RUNNING.md) for the test-database setup.

For more focused checks, run `npm test --workspace frontend` for the frontend tests and `npm test --workspace backend` for backend logic and integration tests. The backend integration tests skip when `TEST_DATABASE_URL` is unset. The frontend type-check can be run with `cd frontend && npx tsc --noEmit`.

## API overview

All API paths are under `/api`. The full request and response schemas are documented in [`docs/api-contracts.yaml`](docs/api-contracts.yaml).

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | API and database health |
| `GET /api/locations` | Public | List active locations |
| `GET /api/locations/search?q=<text>` | Public | Search active locations |
| `GET /api/locations/nearest?lat=<lat>&lng=<lng>` | Public | Find nearby active locations |
| `GET /api/routes?from=<id>&to=<id>` | Public | Get eligible recorded routes and a connected graph route, when available |
| `GET /api/offline/snapshot` | Public | Retrieve active locations and published route geometry for offline caching |
| `POST /api/location-suggestions` | Public | Submit a place suggestion |
| `POST /api/location-issues` | Public | Submit a GPS or location issue report; client report IDs support retry-safe submission |
| `/api/auth/*` | Session | Login, logout, current user, and password operations |
| `/api/admin/*` | Admin or Super Admin | Manage locations, routes, route points, suggestions, uploads, accounts, version history, Trash, and audit workflows, subject to role authorization |

## Deployment

Deployment configuration is included in the repository:

- `netlify.toml` — frontend build and SPA routing
- `render.yaml` — backend service configuration and health check
- `vercel.json` — frontend hosting configuration

Production requires a PostgreSQL database with PostGIS, a strong `JWT_SECRET`, HTTPS, and correctly configured database and frontend origins. Configure SMTP to send password-reset emails. See [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) for operational guidance.

For a production deployment, set `DATABASE_URL`, `DATABASE_SSL=true` when required by the database provider, `COOKIE_SECURE=true`, and the correct `CORS_ORIGINS`, `PUBLIC_BASE_URL`, and `FRONTEND_URL`. The Render configuration runs the migration as part of service startup. The migration provisions a Super Admin only when appropriate credentials are supplied and no Super Admin already exists; it does not overwrite existing accounts.

## Current scope

- Navigation covers outdoor, building-to-building routes. Indoor positioning, floor plans, and room-level directions are not implemented.
- Offline mode supports cached public data and route geometry. Administrative actions and route synchronization require the API; route planning can use the cached client graph when synchronized route data is available.

## Documentation

- [`RUNNING.md`](RUNNING.md) — local setup, testing, and troubleshooting
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — deployment configuration
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — components and data flows
- [`docs/api-contracts.yaml`](docs/api-contracts.yaml) — API contract
- [`docs/demo-and-testing.md`](docs/demo-and-testing.md) — demo and testing guide
- [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) — field-testing checklist
- [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) — deployment runbook
- [`docs/RESEARCH_COMPARISON.md`](docs/RESEARCH_COMPARISON.md) — research comparison
- [`research_implementation_mapping.md`](research_implementation_mapping.md) — requirements-to-implementation mapping

## Project team

- Shravya
- Shreekala
- Vidhusha S Naik
- Yuktha S Mayya

## License

This repository is private and intended for the SMVITM campus navigation project. No redistribution license is currently specified.
