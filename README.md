# SMVITM Campus Navigation System

A full-stack campus wayfinding application for **Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka**. The system combines a searchable campus directory, administrator-recorded walking paths, graph-based route planning, and browser-based GPS navigation.

[![Frontend](https://img.shields.io/badge/Frontend-Netlify-111111)](https://campus-navigation-system-smvitm.netlify.app) [![Backend](https://img.shields.io/badge/Backend-Render-46E3B7)](https://campus-navigation-system-5bj3.onrender.com/api/health) [![Database](https://img.shields.io/badge/Database-PostgreSQL%20%2B%20PostGIS-336791)](https://neon.com/)

**Application:** [campus-navigation-system-smvitm.netlify.app](https://campus-navigation-system-smvitm.netlify.app) · **API health:** [campus-navigation-system-5bj3.onrender.com/api/health](https://campus-navigation-system-5bj3.onrender.com/api/health) · **Version:** 2.0.0

> **Navigation integrity:** Public directions are derived from published walking recordings. If the recorded network does not connect a start to a destination, the application reports that no verified route is available instead of inventing a path.

## Contents

- [Overview](#overview)
- [Capabilities](#capabilities)
- [Routing and algorithms](#routing-and-algorithms)
- [Architecture and data](#architecture-and-data)
- [Technology stack](#technology-stack)
- [Local setup](#local-setup)
- [Environment variables](#environment-variables)
- [Commands, tests, and build](#commands-tests-and-build)
- [API overview](#api-overview)
- [Deployment](#deployment)
- [Limitations and operational notes](#limitations-and-operational-notes)
- [Documentation](#documentation)
- [License](#license)

## Overview

The public application helps students and visitors find campus locations, compare available walking routes, and follow a selected route with live GPS feedback. The administration experience lets authorized staff maintain location data, record walking paths, review suggestions, and publish verified routes.

Campus locations, route metadata, recorded GPS points, route waypoints, user accounts, versions, and audit history are stored in PostgreSQL. Only active locations and published routes are exposed to public planning. Recorded paths and field-verified location data are the source of truth; the application does not infer a walkable path from building coordinates or road maps.

## Capabilities

### Public campus discovery

- Explore the interactive campus map and a searchable, filterable building directory, with location details, categories, and photos.
- Search locations by name, browse by category, and request nearby locations using device coordinates.
- View standard OpenStreetMap, Esri satellite imagery, or the bundled campus drone image.
- Get a clearly labelled approximate nearby-building suggestion from reference coordinates. Where verified boundary geometry is explicitly supplied, point-in-boundary detection is supported; current seed data does not contain verified campus boundaries.
- Submit map- or GPS-positioned missing-place suggestions for administrator review, including review of possible nearby duplicates.
- Share a planned trip using a URL with `?from=<location-id>&to=<location-id>`.

### Route planning and navigation

- Compare eligible published recordings between selected locations. Bidirectional recordings may be followed in reverse; one-way recordings are not reversed.
- When there is no directly recorded route, calculate a shortest path through the connected published walking graph when the locations are connected to it.
- View route distance, waypoints, GPS gaps, and recorded accessibility metadata; choose among eligible recorded alternatives where available.
- Start navigation from a selected campus location or from a GPS position near a recorded path.
- Follow live GPS position on the map with filtered location, path progress, remaining distance, next-landmark guidance, and arrival feedback.
- Receive sustained off-route feedback. When a distinct verified alternative exists, the application offers it for confirmation; it does not switch routes automatically.
- Use optional compass heading and browser text-to-speech guidance. English and Kannada phrases are available when supported by the browser and device.
- Keep navigation faithful to the recorded geometry: GPS gaps are not treated as walkable segments or included in route distance.

### Administration

- Manage campus locations, descriptions, categories, coordinates, images, activation status, and landmarks.
- Capture building coordinates with GPS assistance, inspect fix quality, and use manual/map positioning when needed.
- Record walking paths using device GPS or upload/append GPS points; add named locations as waypoints and edit route directionality, notes, and accessibility fields.
- Inspect route geometry and walking-graph connectivity; publish, deactivate, reactivate, or discard routes through the administrative workflow.
- Require explicit acknowledgement before publishing a route containing a long GPS recording gap.
- Review, edit, approve, or reject public location suggestions.
- View location and route version history, compare snapshots, and restore versions (Super Admin permission required).
- Soft-delete locations and routes and manage the Trash. Super Admins can restore or permanently purge records; expired records are removed by server cleanup.
- Review audit history, including entity changes and actor information (Super Admin permission required).
- Use GPS diagnostics and a field-survey workflow for troubleshooting and location-quality assessment.
- Manage Admin and Super Admin accounts. New accounts can be required to change temporary passwords at first sign-in; password-reset emails can be sent when SMTP is configured.

### Accessibility and offline support

- Store route attributes for stairs, ramps, and covered paths. A `NULL` attribute means **not verified**, not that the feature is absent.
- Filter stairs from route choices; route metadata is informational and does not guarantee accessibility.
- Cache the application shell, previously viewed map tiles, active locations, and published route recordings for supported offline use.
- Browse saved public data offline and continue GPS tracking on an already available route. Authentication, administration, uploads, edits, and publishing require a network connection; no server rerouting is available offline. Map tiles are cached only when viewed, not bulk downloaded.

## Routing and algorithms

### Published walking graph

The backend builds a directed weighted graph from active published route recordings:

1. Consecutive GPS samples form path edges. Edge distance is calculated with the **Haversine formula** and recorded geometry is retained for rendering.
2. Recorded points within **6 metres** are merged into a graph node, allowing nearby recording segments to connect.
3. Source, destination, and waypoint locations anchor graph nodes to recorded samples. If a location is not already an anchor, graph attachment is accepted only within the configured snap distance (`GRAPH_MAX_SNAP_M`, default **40 m**).
4. Routes marked bidirectional add edges in both directions. `one_way` routes add only forward edges.
5. The backend runs **Dijkstra's shortest-path algorithm**, weighted by metres, to find the minimum-distance connected path. The endpoint returns the full route geometry and associated path metadata.

Directly recorded route alternatives are preferred in the public planner; the graph-computed route is used when no direct recorded route is available. The client also contains a `kShortestPaths` graph helper (default `K = 3`); the public backend route endpoint currently returns a single graph shortest path alongside any directly recorded alternatives.

For GPS-origin routing, the client projects a position onto a nearby graph segment, inserts a temporary start node into a copy of the graph, and searches from that point. Navigation recovery uses published geometry only and offers a different path only when one can be found; confirmation remains with the user.

### GPS filtering and route tracking

- **Fix validation:** Checks coordinates, reported accuracy, timestamp age, and ordering before using a fix for route calculations.
- **Position smoothing:** Converts coordinates to a local metric frame and applies a constant-velocity **Kalman filter** using reported GPS accuracy as measurement-noise input. Stationary drift is damped. Implausible jumps are accepted only after three consistent fixes support the new position.
- **Map matching:** Projects filtered GPS positions onto recorded path segments. Progress is measured along route geometry—not straight-line distance to the destination—and is kept monotonic with hysteresis to reduce GPS-noise regressions.
- **Off-route detection:** Uses a default **30 m** base corridor widened by GPS uncertainty, requires three sustained qualifying fixes, and clears with consecutive on-route evidence. Weak-accuracy fixes do not trigger an off-route claim.
- **Arrival detection:** Requires proximity to the final segment and remaining route distance within the accuracy-adjusted threshold, confirmed by consecutive fixes. When surveyed destination coordinates are available, those are also considered.
- **Gap handling:** Time-separated recordings are split into segments. A GPS gap is neither drawn nor counted as traversable distance and cannot cause arrival at an earlier segment's endpoint.

These thresholds are conservative defaults, not accuracy guarantees. See `frontend/src/lib/gpsThresholds.js` for shared values and `backend/.env.example` for server-side settings.

### Building detection and field survey

- When a verified boundary is supplied, the client uses a **ray-casting point-in-polygon** test. Otherwise, nearest reference-point results are explicitly approximate, never an assertion that the user is inside a building.
- Building suggestions are withheld for stale or low-quality fixes, distant locations, or ambiguous nearby candidates. Candidate changes use distance hysteresis and three consistent fixes to avoid rapid switching. A building suggestion never silently changes the selected navigation start.
- The field survey collects GPS readings for **45–60 seconds**, accepts readings with reported accuracy of **15 m or better**, and requires at least **20** accepted samples.
- Survey statistics use a local metric frame, coordinate-wise median absolute deviation (MAD) outlier rejection, inverse-variance weighted averaging, and the 95th-percentile radius of retained samples. This radius describes observed sample spread; it is not a guaranteed GPS error bound.
- Two independent survey sessions more than **8 m** apart are flagged for re-survey. Survey method, sample count, duration, and results can be retained with location history.

## Architecture and data

```text
React + Leaflet browser application
        │ HTTPS / REST (HTTP-only session cookie)
        ▼
Express API (Render)
  ├─ Public locations, routes, suggestions, offline snapshot
  ├─ Authentication and role-protected administration
  └─ Location, route, account, version, audit, and image services
        │ PostgreSQL protocol
        ▼
Neon PostgreSQL + PostGIS
  ├─ Locations and location suggestions
  ├─ Routes, recorded points, and waypoints
  ├─ Users, roles, password-reset tokens
  └─ Version snapshots and audit history
```

The frontend is a Vite-built React single-page application. Leaflet renders the map and path geometry. The Node.js/Express API validates requests, enforces roles, and performs database operations. PostgreSQL stores the system of record; PostGIS supports geography queries and spatial indexes, while `pg_trgm` supports indexed similarity search. The schema migration is designed to be repeatable.

## Technology stack

| Area | Technologies |
| --- | --- |
| Frontend | React 18, Vite, JavaScript/TypeScript tooling, React Router |
| Maps | Leaflet, OpenStreetMap, Esri World Imagery, bundled campus image |
| Backend | Node.js 18+, Express |
| Database | PostgreSQL, Neon, PostGIS, `pg_trgm` |
| Authentication | JWT, HTTP-only cookies, `bcryptjs` |
| Validation and protection | Zod, Helmet, CORS, `express-rate-limit` |
| Offline | Service worker, IndexedDB, cached map tiles |
| Testing | Node.js built-in test runner; PostGIS-backed integration tests |
| Hosting | Netlify (frontend), Render (API), Neon (database) |

## Local setup

### Prerequisites

- Node.js **18 or newer** and npm
- PostgreSQL with PostGIS; Docker Compose is provided for local development
- A modern browser. Geolocation and service-worker features require HTTPS or `localhost`.

### 1. Install dependencies

Run from the repository root:

```bash
npm install
```

The root package uses npm workspaces for both `frontend` and `backend`.

### 2. Start a local PostGIS database

With Docker installed and running:

```bash
docker compose up -d db
```

The provided Compose service uses `localhost:5432` with database `campus_nav`, username `postgres`, and password `postgres`. For a managed or existing PostgreSQL server, create a database with PostGIS enabled and update `DATABASE_URL` and `DATABASE_SSL` below.

### 3. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env` before first startup. At minimum, set a private `JWT_SECRET` of at least 32 characters and replace the example Super Admin credentials with your own. For a fresh database, set `SUPERADMIN_EMAIL` and `SUPERADMIN_PASSWORD` so the initial campus seed can create its administrator account.

Generate a suitable random JWT secret with:

```bash
node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"
```

Never commit `backend/.env`, real credentials, or deployment secrets.

### 4. Migrate, seed, and start the services

```bash
# From the repository root
npm run migrate
npm run dev:backend
```

`npm run migrate` applies `backend/db/schema.sql`. On an empty database, it also seeds the SMVITM baseline locations and sample routes; it creates a Super Admin if credentials are configured and no Super Admin exists. Seed route geometry and building coordinates are approximate demonstration data and must be field-verified before real navigation use.

In a second terminal, from the repository root:

```bash
npm run dev
```

Open **http://localhost:5173**. The Vite development server proxies `/api` and `/uploads` to the backend at **http://localhost:4000**. Sign in at `/admin/login` with the configured Super Admin credentials; the first sign-in requires a password change.

To explicitly run the idempotent campus-data seeder later:

```bash
npm run seed:smvitm --workspace backend
```

## Environment variables

The complete local template is [`backend/.env.example`](backend/.env.example). These are the variables recognized by the backend:

| Variable | Required / default | Purpose |
| --- | --- | --- |
| `NODE_ENV` | Optional; `development` | Runtime mode; production changes cookie and email behavior. |
| `PORT` | Optional; `4000` | HTTP port for the API. |
| `DATABASE_URL` | **Required** | PostgreSQL connection string for a PostGIS-enabled database. |
| `DATABASE_SSL` | Optional; `false` | Set `true` when the database provider requires TLS. |
| `JWT_SECRET` | **Required; at least 32 characters** | Secret used to sign and verify session JWTs. Generate a unique value; do not reuse the example. |
| `JWT_EXPIRES_IN` | Optional; `8h` | JWT lifetime. |
| `CORS_ORIGINS` | Optional; `http://localhost:5173` | Comma-separated browser origins allowed to make credentialed API requests. |
| `COOKIE_SECURE` | Optional; production defaults to `true` | Set `true` behind HTTPS; local HTTP development uses `false`. |
| `SUPERADMIN_NAME` | Optional; `Super Admin` | Name for initial Super Admin provisioning. |
| `SUPERADMIN_EMAIL` | Needed to create initial Super Admin | Initial Super Admin login email. The account is not created if it already exists. |
| `SUPERADMIN_PASSWORD` | Needed to create initial Super Admin; **10+ characters** | Temporary initial password. It must be changed after first login. |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Optional | Used by `npm run seed:accounts` to create an Admin account. Password must be 10+ characters. |
| `STORAGE_DRIVER` | Optional; `local` | Currently only `local` is supported. Use durable storage for production uploads. |
| `UPLOAD_DIR` | Optional; `uploads` | Directory used by the local image storage driver. |
| `PUBLIC_BASE_URL` | Optional; based on `PORT` | Public API origin used to construct uploaded-image URLs. |
| `MAX_IMAGE_MB` | Optional; `3` | Maximum accepted image upload size in MiB. |
| `DUPLICATE_RADIUS_M` | Optional; `15` | Spatial radius for nearby-location duplicate checks, in metres. |
| `TRASH_RETENTION_DAYS` | Optional; `30` | How long soft-deleted records remain restorable before cleanup. |
| `GRAPH_MAX_SNAP_M` | Optional; `40` | Maximum distance for an unanchored location-to-walking-graph snap, in metres. |
| `GPS_GAP_AFTER_MS` | Optional; `15000` | Time gap between recorded route points that requires explicit acknowledgement when publishing. |
| `LOGIN_RATE_LIMIT_MAX` | Optional; `10` | Login attempts per IP per 15-minute window. |
| `SMTP_URL` | Optional in development | Nodemailer transport URL. Required in production to send password-reset emails. |
| `MAIL_FROM` | Optional; `Campus Navigation <no-reply@localhost>` | Sender for password-reset email. |
| `FRONTEND_URL` | Optional; `http://localhost:5173` | Frontend origin used when constructing password-reset links. |

Without SMTP configuration in development, reset links are written to the backend console. The frontend does not need a local environment file for the default Vite setup. If connecting it directly to a different API origin, set `VITE_API_URL` in `frontend/.env.local` and add the frontend origin to `CORS_ORIGINS`.

## Commands, tests, and build

From the repository root:

```bash
# Start the frontend and backend in separate terminals
npm run dev
npm run dev:backend

# Apply database schema
npm run migrate

# Run frontend and backend tests
npm test

# Build the production frontend
npm run build
```

The backend integration suite requires an **isolated** PostGIS test database. It truncates test tables during setup; never point `TEST_DATABASE_URL` at a database containing data you need. Without this variable, the integration tests skip themselves. Example:

```bash
TEST_DATABASE_URL=postgresql://postgres:postgres@localhost:5432/campus_nav_test npm test --workspace backend
```

See [`RUNNING.md`](RUNNING.md) for additional local testing and troubleshooting guidance.

## API overview

All API paths are under `/api`. The full request and response contract is in [`docs/api-contracts.yaml`](docs/api-contracts.yaml).

| Endpoint | Access | Purpose |
| --- | --- | --- |
| `GET /api/health` | Public | API and database health check. |
| `GET /api/locations` | Public | List active locations. |
| `GET /api/locations/search?q=<text>` | Public | Search active locations. |
| `GET /api/locations/nearest?lat=<lat>&lng=<lng>` | Public | Find nearby active locations. |
| `GET /api/locations/:id` | Public | Retrieve an active location. |
| `GET /api/routes?from=<id>&to=<id>` | Public | Retrieve recorded route alternatives and, when available, a graph-computed shortest route. |
| `GET /api/offline/snapshot` | Public | Download active locations and eligible published route geometry for local caching. |
| `POST /api/location-suggestions` | Public | Submit a missing-place suggestion. |
| `/api/auth/*` | Session operations | Login, logout, current user, password change, and password reset. |
| `/api/admin/*` | Admin or Super Admin | Location/route management, route graph inspection, suggestions, history, uploads, accounts, Trash, and audit tools, subject to role authorization. |

## Deployment

Deployment configuration is included in the repository:

- **Frontend:** `netlify.toml` configures the Vite build, SPA fallback, and same-origin `/api` and `/uploads` proxy.
- **Backend:** `render.yaml` configures the Node service, migrations, and health check.
- **Database:** PostgreSQL with PostGIS; the live deployment uses Neon.

For production, set `DATABASE_URL`, `DATABASE_SSL=true`, a strong `JWT_SECRET`, `COOKIE_SECURE=true`, and correct `CORS_ORIGINS`, `PUBLIC_BASE_URL`, and `FRONTEND_URL`. Configure `SMTP_URL` and `MAIL_FROM` to deliver reset emails. The current storage driver is local filesystem storage and is not durable across ephemeral host restarts; use persistent object storage for production images. Do not expose seeded temporary credentials.

- [Live frontend](https://campus-navigation-system-smvitm.netlify.app)
- [Live backend health check](https://campus-navigation-system-5bj3.onrender.com/api/health)

## Limitations and operational notes

- The system supports outdoor, building-to-building wayfinding over published recorded paths. Indoor, floor, room, door, and indoor positioning features are not implemented.
- Seeded locations and route traces are approximate. Replace or verify them with on-campus field recordings before relying on directions.
- GPS accuracy depends on device hardware, permissions, browser behavior, satellite visibility, and surroundings. Thresholds are safeguards, not accuracy guarantees.
- A route is unavailable when published recordings are missing, disconnected, direction-restricted, or too far from a location to establish a valid graph connection. The application does not infer a missing path.
- Current campus data has no verified building-boundary polygons. Reference-point results are suggestions, not proof of being inside a building.
- Offline use depends on previously cached data. Cached map tiles are limited to tiles previously viewed; navigation recovery and route updates require connectivity.
- Accessibility fields may be unknown or incomplete. `NULL` means not verified and should not be interpreted as a positive accessibility assessment.
- Local image uploads can be lost when a hosting instance is replaced. Production deployments need persistent image storage.
- Soft-deleted data is restorable for **30 days by default**; `TRASH_RETENTION_DAYS` changes the retention window.

## Documentation

- [`RUNNING.md`](RUNNING.md) — local setup, GPS testing, and troubleshooting
- [`DEPLOYMENT.md`](DEPLOYMENT.md) — deployment configuration and operations
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) — component map and data flows
- [`docs/api-contracts.yaml`](docs/api-contracts.yaml) — API contract
- [`docs/demo-and-testing.md`](docs/demo-and-testing.md) — demo and testing guide
- [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) — on-campus field-testing checklist
- [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) — deployment runbook
- [`docs/RESEARCH_COMPARISON.md`](docs/RESEARCH_COMPARISON.md) — research comparison
- [`research_implementation_mapping.md`](research_implementation_mapping.md) — requirements-to-implementation mapping

## Project team

- Shravya
- Shreekala
- Vidhusha S Naik
- Yuktha S Mayya

## License

This repository is private and is intended for the SMVITM campus navigation project. A public redistribution license is not currently specified.
