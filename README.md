# SMVITM Campus Navigation System

## Implement graph-based campus navigation and live route rendering

Commit: `3a0e024`

A full-stack campus navigation platform for **Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka**.

## Version 2.0 — Release Candidate

The second major release of the SMVITM Campus Navigation System builds on the stable 1.0 foundation with improved building discovery, more reliable graph-based route planning, and expanded administrative tools for managing campus locations and walking routes.

### Features

- Explore campus buildings through a clearer directory and details view, with photos displayed without cropping.
- Plan and follow GPS-based pedestrian navigation using published walking routes and connected recorded paths, including intermediate waypoints and route alternatives.
- View live GPS status during map use and navigation. Building identification remains approximate unless verified building boundaries are available.
- Manage locations on standard or satellite maps, with automatic GPS assistance when adding a location.
- Move locations and routes to Trash and restore them within 60 days. Routes associated with a trashed location are restored with that location.
- Continue using supported cached public data while offline, with separate administrative access.

### Technology

React, Leaflet, Node.js, Express, Neon PostgreSQL with PostGIS; deployed on Netlify and Render.

### Scope and limitations

Navigation is based on recorded and published pedestrian paths; the system does not invent a connection when a verified graph route is unavailable. GPS accuracy depends on device and environmental conditions. Building-boundary mapping and precise building-entry detection are not included, and indoor, floor-level, and room-level navigation are not supported. Field validation may be needed to improve location accuracy.

Items in Trash are retained for 60 days, after which they are permanently removed by scheduled cleanup.

### Links

- [Application](https://campus-navigation-system-smvitm.netlify.app)
- [Backend health](https://campus-navigation-system-5bj3.onrender.com/api/health)
- [Source code](https://github.com/yukthasmayya8/Campus-Navigation-System)

Developed as a campus-focused technical project for Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal.

[![Backend](https://img.shields.io/badge/Backend-Render-46E3B7)](https://campus-navigation-system-5bj3.onrender.com/api/health)
[![Frontend](https://img.shields.io/badge/Frontend-Netlify-black)](https://campus-navigation-system-smvitm.netlify.app)
[![Database](https://img.shields.io/badge/Database-Neon%20+%20PostGIS-00A6FF)](https://neon.com/)
[![License](https://img.shields.io/badge/License-Private-red)](#license)

---

## Overview

The SMVITM Campus Navigation System is a browser-based pedestrian navigation application designed around **published, GPS-recorded campus routes** that are transformed into a **connected walking network**. Students and visitors can find campus buildings, choose a start and destination, compare route alternatives, follow live GPS position on the map, and use previously downloaded public data while offline. Administrators can record real walking paths, manage buildings and route metadata, publish verified routes, and review history.

The system does not infer paths from roads or building coordinates. Approved route recordings are the source of truth: the walking graph is built from published recordings, and building-to-building route alternatives are derived from graph connectivity over that recorded geometry.

---

## Core Features

### Graph-Based Routing (NEW)

- **Walk once, navigate anywhere**: Recorded paths are converted into a connected walking graph. Landmarks (source, waypoints and destination) anchor graph nodes, so one continuous recording split at B, C and D enables every connected journey between A, B, C, D and E.
- **One recording enables many routes**: A single recording of `Central Library → Department → Playground → Canteen` automatically makes these routes available:
  - `Library → Canteen` (via graph connectivity)
  - `Canteen → Library` (bidirectional reverse)
  - `Department → Canteen`
  - `Playground → Library`
  - And any other connected combination
- **Bidirectional reverse**: For routes recorded as `bidirectional`, reverse navigation works without re-recording.
- **Graph construction**: Backend builds the walking graph from all active published routes. The frontend consumes the graph for GPS-origin routing and recovery planning.
- **No invented connections**: A building is snapped onto a recorded path only when it is within the configured `GRAPH_MAX_SNAP_M` distance (default 40 m); otherwise no route is returned instead of a fabricated one.

### Buildings, Trash and Approval

- **Public building browser**: `/buildings` lists and filters active buildings with an uncropped photo card; opening a card goes to `/buildings/:id` for the full building information page, map and navigation link.
- **Stored categories**: Building category is a real database column (Academic, Admin, Library, Food, Sports, Other) used by both the map and the list, not inferred on the client.
- **Soft delete and Trash**: Deleting a location or route hides it publicly immediately but keeps a restorable copy. Super Admins can restore or permanently delete from the **Trash** tab for the configured `TRASH_RETENTION_DAYS` window (default 30 days).
- **Route approval**: A Super Admin can explicitly approve a draft route; approval publishes it and records `approved_by` / `approved_at` in the route version and audit history.
- **Audit filtering**: The append-only audit log can be filtered by entity type, entity ID, action text and date range, and shows before/after values.

### Live GPS Navigation

- Continuous GPS location updates using browser Geolocation API
- Position filtering with accuracy-weighted smoothing
- Route projection and progress calculation along recorded path geometry
- Remaining distance calculation via path progression (not straight-line)
- Next landmark and turn-by-turn instructions derived from verified path geometry
- Off-route detection with three-consecutive-fix threshold
- Arrival detection when near surveyed entrance or route end
- Re-routing using verified walking graph when user goes off-route
- GPS accuracy handling with safety margins and conservative thresholds

### Building Discovery & Search

- Search active campus buildings by name or category
- Nearest-building detection from browser GPS
- Submit missing-place suggestions for administrator review
- Category-based filtering (Academic, Library, Food, Admin, Sports, Other)

### Route Planning & Selection

- Compare published routes between selected buildings (recorded paths take priority)
- Graph-based fallback when no recorded route exists between selected locations
- Filter routes by accessibility (stairs, ramp, covered paths)
- View route metadata: distance, waypoints, GPS gaps, accessibility fields
- Shareable deep links: `?from=<id>&to=<id>`

### Map & Navigation Modes

- Standard (OpenStreetMap), Satellite (Esri World Imagery), and Drone (bundled campus image) modes
- Live GPS marker with accuracy circle
- Follow-me/map-recenter control
- Route polyline rendering with gap markers
- Route rendering works in all map modes

### Administration (Admin Only)

- Record or upload campus paths once (GPS track recording)
- Add or edit buildings and landmarks
- Process recorded GPS tracks into reusable graph segments
- Inspect graph connectivity and node merges
- Correct path connections through admin inspection
- Manage walkability and direction restrictions
- Publish/deactivate/reactivate routes with GPS-gap acknowledgement
- Review location and route version history
- Audit log review
- Field Survey Mode: collect 45–60 s survey at building entrance (≥20 fixes within 15 m accuracy ceiling, MAD outlier rejection, 95% radius)
- Admin GPS diagnostics panel

### Offline Support

- IndexedDB caches active locations and published routes with full geometry
- Service worker caches map tiles
- Offline mode uses previously downloaded server-published route geometry only
- No route synthesis or GPS direction generation when offline
- Authenticated administration requires network access

### Accessibility Metadata

- `NULL` means "not verified" (never "no")
- `has_stairs`, `has_ramp`, `is_covered` fields
- Accessibility-first route filtering: hide routes recorded with stairs
- Routes without stairs shown by default; with stairs shown only when accessibility filter is off

---

## How the Walking Graph Works

### Construction

1. **Collect GPS points** from all active published routes
2. **Merge nodes**: Points within 6 metres are merged into shared nodes, connecting path endpoints across different recordings
3. **Create edges**: Consecutive point pairs form directed edges with preserved GPS geometry and distance
4. **Bidirectional support**: Routes recorded as `bidirectional` add edges in both directions; one-way routes only add forward direction
5. **Result**: A connected graph where any two reachable locations have a path through the network

### Route Calculation

1. **User selects start/destination**
2. **Try recorded routes first** (exact endpoint matches from backend `GET /api/routes`)
3. **Fall back to graph routes** (Dijkstra shortest path on walking graph)
4. **If no path exists**, return "no verified route available"
5. **Return full geometry** for Leaflet rendering

### Reverse Navigation

- **Bidirectional routes**: Graph automatically includes reverse edges; Dijkstra finds reverse paths naturally
- **One-way routes**: Reverse navigation correctly disabled (path was recorded as one-way)

---

## API Endpoints

| Endpoint | Description |
|---|---|
| `GET /api/routes?from=<id>&to=<id>` | Recorded routes + graph route fallback |
| `GET /api/admin/walking-graph` | Returns complete walking graph (nodes + edges) for admin inspection |
| `GET /api/admin/walking-route` | Calculates graph route between two locations |
| `GET /api/locations` | Active buildings for public discovery |
| `GET /api/locations/search?q=<text>&limit=<count>` | Building search |
| `GET /api/offline/snapshot` | Cached locations + routes for offline use |
| `POST /admin/routes` | Create draft route (admin) |
| `POST /admin/routes/:id/publish` | Publish route (admin, requires gap acknowledgement) |

---

## Recent Capabilities

- **Graph-based GPS-origin planning**: Converts published routes into a connected graph, supports bidirectional edges, Dijkstra shortest paths, and point-to-segment projection for intermediate starting positions
- **Confirmation-only off-path recovery**: After three sustained off-path readings, offers a different published path only when one exists; destination remains unchanged; user confirms switch
- **Stop and retry controls**: Live navigation can be stopped explicitly; GPS capture/navigation can recover from weak fixes without changing the selected route automatically
- **Satellite map**: Free Esri World Imagery (no API key, proper attribution)
- **Campus drone imagery**: Bundled `campus-drone.jpg` as visual reference layer
- **Missing-place workflow**: Public users submit GPS- or map-positioned suggestions; admins can edit, approve, or reject with nearby-duplicate confirmation
- **Admin GPS diagnostics**: Authorized admins can inspect structured snapshot of GPS confidence, filtering, route matching, building suggestions, and arrival state
- **GPS-first building capture**: Admins wait for acceptable fresh fix, review coordinates/accuracy/timestamp, retry if needed, fall back to manual/map entry
- **Landmark marking during recording**: Admins can create new landmarks at current GPS position while recording a route
- **Route editing**: Admins can edit route metadata (name, directionality, stairs/ramp/covered, notes) after recording
- **GPS-gap acknowledgement**: Publishing routes with GPS gaps requires explicit `acknowledgeGaps`; otherwise backend rejects with `409 GPS_GAPS_UNACKNOWLEDGED`
- **Field Survey Mode**: Admins collect 45–60 s survey at building entrance (≥20 accepted fixes within 15 m accuracy ceiling, MAD outlier rejection, 95% radius reported as accuracy)
- **Shareable deep links**: `?from=<id>&to=<id>` with compass heading UI, spoken English/Kannada guidance, accessibility-first stairs filter, and "Recorded" trust labels
- **PWA/offline**: Service worker caches shell + assets + viewed tiles; IndexedDB caches locations/routes; offline banner and fallback
- **Same-origin API proxy**: Netlify/Vercel proxy `/api` and `/uploads` to Render for reliable cookie auth

### Recent updates (this branch)

- **Live navigation route fix**: Fixed a Start Navigation click-handler bug that passed the click event as the route object, which could clear the selected route and show “No walkable route geometry is available for this route”. Navigation now resolves the real selected route and keeps its geometry through preview → navigation → tracker → map.
- **Turn-by-turn guidance (geometry-based)**: Navigation now shows next-instruction cues (continue/turn/arrive), distance to next turn, destination, remaining distance/ETA, and GPS status. Turn cues are computed from actual route geometry and spoken in English/Kannada (device speech support required).
- **Route visibility during navigation**: The selected route remains visible during navigation; the remaining route is highlighted while the travelled portion is faded. The map fits to the route when navigation starts.
- **Route selection UX**: First available route is auto-selected after route lookup so the route line is visible immediately; Start Navigation opens the guidance panel.
- **Offline fallback hardening**: Public route/location lookups fall back to cached IndexedDB snapshot data when offline; graph/route fallback shapes are handled more defensively.
- **Admin recorder waypoint persistence**: Landmarks added during recording are saved as locations and persisted as route waypoints on the draft route (publish still required for public/graph routing).
- **Location issue reporting**: Public users can submit location/GPS issue reports (queued offline when needed); admins can triage reports in the dashboard.
- **Mobile/UI polish**: Map controls/layout adjusted for small screens; Netlify injected badge is hidden defensively to avoid obstructing map UI.

---

## Feature Overview

| Area | Public feature | Administrative feature |
|---|---|---|
| Building discovery | Search active buildings, view details, locate nearest building, submit missing-place suggestions | Create, update, activate, deactivate buildings; upload images; review/approve/reject suggestions |
| Route planning | Compare published routes; graph fallback when no recorded route exists | Record GPS tracks, create drafts, add waypoints, publish routes; inspect graph connectivity |
| Navigation | Live GPS tracking, remaining distance, off-path alerts, arrival detection, re-routing via graph | Preview gaps and route metadata before publishing; Field Survey Mode |
| Map layers | Standard, satellite, drone | — |
| Accessibility | View stairs/ramp/covered metadata; filter routes without stairs | Set accessibility metadata (stairs, ramp, covered); NULL means "not verified" |
| Offline use | Cached buildings and route alternatives from snapshot | Not available for writes or administration |
| Data governance | Read current active public state | Manage versions, restore snapshots, audit logs |
| Accounts | Log in, change passwords, reset passwords | Manage Admin/Super Admin users; force password change |
| Shareable links | `?from=<id>&to=<id>` deep links | — |

---

## Public Users

- Interactive Leaflet campus map with building search and category filtering
- Building-to-building route planning (recorded paths take priority; graph fallback available)
- Live GPS position tracking with off-path alerts and arrival detection
- Route navigation with remaining distance, next instructions, and arrival confirmation
- Submit missing-place suggestions for administrator review
- Shareable deep links (`?from=<id>&to=<id>`)
- Compass heading UI, spoken English/Kannada guidance (text-to-speech optional)
- Accessibility-first stairs filter
- Multiple published route alternatives
- Live position tracking and off-path alerts
- Recorded-route navigation with arrival detection and user-confirmed alternatives
- IndexedDB and service-worker offline support (uses cached data only)

### Building Detection (Approximate)

- Verified boundary polygons produce `inside` result when supplied
- With current seed data, detections are approximate reference-point suggestions
- labelled **approximate** suggestions based on reference coordinates
- Poor accuracy, stale fixes, equidistant/“between” cases, and outside-campus cases produce no building claim
- A pair of nearby buildings remains ambiguous when the nearest candidate's lead over the next candidate is no greater than the larger of 12 m or the reported GPS accuracy
- Hysteresis requires three consistent fixes before an approximate suggestion switches buildings
- A suggestion never writes the navigation source: user must explicitly choose a start building or choose "Route from my current location"

---

## Administrators

- Admin and Super Admin role separation
- Cookie-based JWT authentication
- Force-password-change support
- Location CRUD and activation lifecycle
- GPS route recording and batch point uploads
- Route publishing and lifecycle management (including GPS-gap acknowledgement)
- Review, edit, approve, and reject missing-place suggestions
- Location and route version history
- Super Admin restoration and account management
- Audit-log review
- Admin-only GPS diagnostics with copyable troubleshooting snapshot
- Field Survey Mode: collect 45–60 s survey (≥20 fixes within 15 m accuracy ceiling, MAD outlier rejection, 95% radius, survey method + session history)
- Admin GPS diagnostics panel (raw/filtered fixes, filtering outcome, GPS confidence, route matching, off-route progress, building-detection ambiguity, arrival status)
- Admin building capture: wait for fresh fix, reject >30 m, prefer ≤20 m, sample briefly to report spread, show capture-spread note, manual/map entry fallback
- GPS diagnostics and building capture helpers

---

## Technology Stack

| Area | Technology |
|---|---|
| Frontend | React 18, Vite, TypeScript tooling, Leaflet |
| Backend | Node.js, Express |
| Database | PostgreSQL, Neon, PostGIS, `pg_trgm` |
| Authentication | JWT, HTTP-only cookies, bcryptjs |
| Validation | Zod |
| Security | Helmet, CORS, express-rate-limit |
| Offline | IndexedDB, service worker, cached map tiles |
| Graph algorithms | Dijkstra shortest-path, point-to-segment projection |
| Hosting | Netlify and Render |

---

## Live Deployment

| Component | URL |
|---|---|
| Backend health | https://campus-navigation-system-5bj3.onrender.com/api/health |
| Render API | https://campus-navigation-system-5bj3.onrender.com |
| Netlify site | https://campus-navigation-system-smvitm.netlify.app |

Set `VITE_API_URL` to the public Render API origin.

---

## Local Development

### Prerequisites

- Node.js 18 or newer
- npm
- PostgreSQL 14 or newer with PostGIS
- Modern browser with geolocation support
- HTTPS or `localhost` for GPS and PWA features

### Install dependencies

From the repository root:

```bash
npm install
```

This installs both the `frontend` and `backend` npm workspaces.

### Start PostgreSQL

Docker Compose is supported:

```bash
docker compose up -d db
```

Default local database settings:

```text
Host: localhost
Port: 5432
Database: campus_nav
User: postgres
Password: postgres
```

### Configure the backend

```bash
cd backend
cp .env.example .env
```

Minimum local configuration:

```env
NODE_ENV=development
DATABASE_URL=postgresql://postgres:postgres@localhost:5432/campus_nav
DATABASE_SSL=false
JWT_SECRET=replace-with-a-random-string-at-least-32-characters
CORS_ORIGINS=http://localhost:5173
COOKIE_SECURE=false
STORAGE_DRIVER=local
PUBLIC_BASE_URL=http://localhost:4000
FRONTEND_URL=http://localhost:5173
```

### Migrate and seed

```bash
cd backend
npm run migrate
npm run seed:accounts
npm run seed:smvitm
npm run dev
```

The backend listens on `http://localhost:4000`.

### Start the frontend

In a separate terminal:

```bash
cd frontend
npm install
npm run dev
```

Open `http://localhost:5173`.

---

## Database Setup

Apply the complete schema:

```bash
cd backend
npm run migrate
```

For hosted PostgreSQL:

```env
DATABASE_URL=postgresql://<user>:<password>@<host>/<database>?sslmode=require
DATABASE_SSL=true
```

The migration creates PostGIS and trigram extensions and is safe to run repeatedly.

### Seed accounts

Never commit administrator passwords. Find the generated `SUPERADMIN_PASSWORD` in Render's Environment settings; the account `superadmin@smvitm.ac.in` must change it at first login. For other environments, set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` and run `npm run seed:superadmin` from `backend/`.

To reset an existing Super Admin, set `SUPERADMIN_EMAIL` and a new temporary `SUPERADMIN_PASSWORD` as Render environment secrets, then run `npm run reset:superadmin` from the Render Shell. This command updates only that Super Admin and forces a password change at next login. Remove the temporary password environment value after the command completes.

After signing in, use the Super Admin **Accounts** tab to create Admin or Super Admin accounts. Generated temporary passwords are shown once and must be changed at first login. Password reset by email requires `SMTP_URL` and `MAIL_FROM` to be configured on the backend.

The optional account seeder creates accounts only when they do not already exist. Set all credentials through the environment before running it:

```bash
npm run seed:accounts
```

Custom credentials can be supplied through:

```env
ADMIN_NAME=Campus Admin
ADMIN_EMAIL=admin@example.edu
ADMIN_PASSWORD=replace-with-a-secure-password
SUPERADMIN_NAME=Super Admin
SUPERADMIN_EMAIL=superadmin@example.edu
SUPERADMIN_PASSWORD=replace-with-a-secure-password
```

Seed scripts do not reset existing account passwords. Use the password-reset flow or the administrator account tools instead.

---

## Production Deployment

### Backend: Render

Use `render.yaml` as the Render Blueprint.

Required Render variables:

```env
DATABASE_URL=<Neon PostgreSQL URL>
DATABASE_SSL=true
JWT_SECRET=<random secret of at least 32 characters>
COOKIE_SECURE=true
CORS_ORIGINS=https://campus-navigation-system-smvitm.netlify.app
PUBLIC_BASE_URL=<Render backend URL>
FRONTEND_URL=https://campus-navigation-system-smvitm.netlify.app
```

### Frontend: Netlify

The repository's `netlify.toml` provides the deployment configuration:

```text
Base Directory: frontend
Build Command: npm run build
Publish Directory: dist
```

In production the frontend uses the same-origin `/api` proxy defined in `netlify.toml`; no `VITE_API_URL` or `frontend/.env.production` is required.

---

## Security

- Use HTTPS for browser geolocation and secure cookies
- Keep database credentials and JWT secrets only in deployment environment variables
- Never commit `.env` files or credentials
- Rotate any credential that has been exposed in chat or source control
- Set `COOKIE_SECURE=true` and a restricted `CORS_ORIGINS` value in production
- Replace the local filesystem image driver with durable object storage before production use
- Change all seeded passwords before public deployment
- Restrict Super Admin account creation and restore operations
- Review audit logs and database backups regularly

---

## Limitations

- **Scope**: Outdoor, building-to-building wayfinding over published walking polylines. No indoor floors, rooms, doors, or building-entrance routing.
- **Route discovery**: Building-to-building alternatives require exact endpoints and active/published route records. Backend cannot generate or infer a route for endpoint pairs with no eligible recording.
- **GPS-origin routing**: GPS position must be within 60 metres of a graph edge and destination within 60 metres of a graph node. Missing, disconnected, or unrecorded campus paths are not invented.
- **Off-path behavior**: Three sustained readings beyond the accuracy-adjusted threshold (30 m minimum) trigger a recovery offer. App does not automatically switch routes; user must confirm suggested alternate.
- **GPS dependence**: Accuracy, arrival, and off-path decisions depend on browser permissions, device hardware, satellite conditions, surroundings, and OS behavior.
- **Building detection**: Approximate suggestions based on stored reference coordinates; not a claim user is inside building. Verified boundary detection requires boundary data not currently in database.
- **Seed quality**: Seeded building coordinates and routes are approximate. Require field verification and replacement with real recordings before use for real-world navigation.
- **GPS gaps**: Time or explicit interruptions split route segments. UI does not join across a gap or count gap as walkable distance.
- **Offline**: Cached public locations/routes and viewed map tiles can remain usable, but authentication, administration, uploads, route publishing, and all writes require network access.
- **Accessibility metadata**: `NULL` means "not verified," not "stairs absent," "ramp absent," or "not covered."
- **Storage**: Uploaded images use local server storage. Durable object storage required for resilient production deployment.

---

## Documentation

- [`RUNNING.md`](RUNNING.md) - detailed local setup and troubleshooting
- [`DEPLOYMENT.md`](DEPLOYMENT.md) - deployment operations
- [`docs/api-contracts.yaml`](docs/api-contracts.yaml) - OpenAPI contract
- [`docs/demo-and-testing.md`](docs/demo-and-testing.md) - testing and demonstration guide
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) - architecture diagram and component/flow map
- [`docs/GAP_REPORT.md`](docs/GAP_REPORT.md) - Phase A repository gap report
- [`docs/FINAL_TRUTH_REPORT.md`](docs/FINAL_TRUTH_REPORT.md) - final consolidated truth report
- [`docs/RESEARCH_COMPARISON.md`](docs/RESEARCH_COMPARISON.md) - research comparison and novelty statement
- [`docs/JUDGE_QA.md`](docs/JUDGE_QA.md) - critical examination and viva answers
- [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) - Phase H on-campus field testing checklist
- [`docs/SURVEY_TEMPLATE.csv`](docs/SURVEY_TEMPLATE.csv) - field survey CSV template (TEMPLATE ONLY)
- [`docs/DEMO_SCRIPT.md`](docs/DEMO_SCRIPT.md) - five-minute demo script
- [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) - deployment runbook
- [`research_implementation_mapping.md`](research_implementation_mapping.md) - requirements-to-implementation mapping

---

## Project Team

- Shravya
- Shreekala
- Vidhusha S Naik
- Yuktha S Mayya

---

## License

This repository is private and is intended for the SMVITM campus navigation project. A public redistribution license is not currently defined.

---

## Implementation Details (Latest)

### Graph-Based Navigation

The core innovation: recorded GPS tracks are converted into a connected walking graph. The `walkingGraph` service (`backend/src/services/walkingGraph.js`) builds the graph from published routes, merging nodes within 6 metres. This enables:

- **Dynamic route calculation**: Dijkstra shortest-path on the walking graph
- **Reverse navigation**: Bidirectional routes reverse naturally via graph edges
- **GPS-origin routing**: User's GPS position projected onto nearest graph edge, then Dijkstra to destination node
- **Recovery planning**: Off-route detection offers alternative graph paths from current position

The graph is built from `GET /api/offline/snapshot` data and consumed by `frontend/src/lib/routeLogic.js` and `frontend/src/api.js`.

### Recent Additions

- Graph-based GPS-origin planning (frontend `routeGraph.js`)
- Confirmation-only off-path recovery
- Stop and retry controls
- Satellite map (Esri World Imagery, no API key)
- Campus drone imagery layer
- Missing-place workflow with admin approval
- Admin GPS diagnostics panel
- GPS-first building capture
- Landmark marking during route recording
- Route editing after recording
- GPS-gap acknowledgement on publish
- Field Survey Mode (45–60 s, MAD outlier rejection, 95% radius)
- Shareable deep links (`?from=&to=`), compass heading, spoken guidance, stairs filter, "Recorded" trust labels
- PWA/offline with service worker + IndexedDB
- Same-origin API proxy (`/api` → Render for cookie auth)
- CI: GitHub Actions with PostGIS service container

---

## Folder Structure

```text
frontend/
  src/pages/       Public and administrative screens
  src/components/  Map, search, route, and admin components
  src/lib/         Tracking, offline, geometry, route helpers, route graph
  public/          PWA manifest, icons, service worker, campus-drone.jpg

backend/
  src/routes/      Public, authentication, and admin endpoints
  src/services/    Business logic: walking graph, route calculation, GPS diagnostics
  src/middleware/  Authentication and error handling
  db/schema.sql    Idempotent PostgreSQL/PostGIS migration
  scripts/         Migration and account seed scripts

docs/
  api-contracts.yaml
  demo-and-testing.md
  ARCHITECTURE.md
  GAP_REPORT.md
  FINAL_TRUTH_REPORT.md
  RESEARCH_COMPARISON.md
  JUDGE_QA.md
  FIELD_TESTING.md
  SURVEY_TEMPLATE.csv
  DEMO_SCRIPT.md
  DEPLOYMENT_RUNBOOK.md
  research_implementation_mapping.md

netlify.toml
package.json  (root workspace config)
README.md
```

---

## Recent Capabilities List (Concise)

- Graph-based navigation (walk once, navigate anywhere)
- Reverse navigation for bidirectional paths
- Live GPS navigation with progress tracking
- Leaflet route rendering in all map modes (standard/satellite/drone)
- Admin graph inspection and connectivity correction
- No deleted recordings (all preserved, graph built from existing data)
- Compatible with Netlify/Frontend/Render/Neon deployment