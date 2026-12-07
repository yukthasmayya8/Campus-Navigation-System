# SMVITM Campus Navigation System

A full-stack campus wayfinding application for **Shri Madhwa Vadiraja Institute of Technology and Management (SMVITM), Bantakal, Karnataka**. Visitors can explore campus locations and navigate published walking routes; authorized administrators can maintain location data and record, review, and publish routes.

**Live application:** [campus-navigation-system-smvitm.netlify.app](https://campus-navigation-system-smvitm.netlify.app)

**API health:** [campus-navigation-system-5bj3.onrender.com/api/health](https://campus-navigation-system-5bj3.onrender.com/api/health)

> **Route integrity:** Directions use published walking-route recordings and connected paths in that verified network. The application does not invent a route when no usable recorded path connects the selected locations.

## Contents

- [Features](#features)
- [Route planning and GPS behavior](#route-planning-and-gps-behavior)
- [Architecture and data model](#architecture-and-data-model)
- [Technology stack](#technology-stack)
- [Run locally](#run-locally)
- [Configuration](#configuration)
- [Commands and tests](#commands-and-tests)
- [API overview](#api-overview)
- [Deployment](#deployment)
- [Scope and limitations](#scope-and-limitations)
- [Documentation](#documentation)

## Features

### Find places and plan a route

- Browse an interactive campus map and searchable building directory, with location details, categories, and photos.
- Search active locations by name or find nearby locations using device coordinates. Nearby building results are suggestions based on reference coordinates, not proof that someone is inside a building.
- Switch between the available map views, inspect location details, and share a planned trip using `?from=<location-id>&to=<location-id>` URL parameters.
- Compare published route options and view route distance, waypoints, GPS recording gaps, and recorded accessibility details.
- Plan a route through connected published recordings when no direct recording is available. One-way recordings are not reversed.
- Submit a missing-place suggestion or a location/GPS issue report for administrator review.

### Navigate with GPS

- Follow a selected route with live position, route progress, remaining distance, and landmark guidance.
- Validate and filter GPS fixes, then match the current position to recorded route geometry to reduce the effect of stale, inaccurate, or noisy readings.
- Receive off-route and arrival feedback. When another verified route is available, the app offers it for confirmation rather than switching automatically.
- Start from a selected campus location or, when a route can be connected to the recorded network, from the current GPS position.
- Use optional compass heading and spoken guidance when supported by the browser and device; guidance phrases include English and Kannada.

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

## Route planning and GPS behavior

### Published walking network

The backend builds a directed weighted graph from active, published route recordings:

1. Consecutive recorded points form walkable edges. Edge distance is calculated from their coordinates, and the original geometry is retained for rendering.
2. Points within **6 metres** are merged into a graph node so that nearby recordings can connect.
3. Route endpoints and named waypoints act as graph anchors. If a location cannot be matched to an existing anchor, it must be within the configured snap distance (`GRAPH_MAX_SNAP_M`, default **40 metres**) of the walking network.
4. Bidirectional routes contribute edges in both directions. A route marked `one_way` contributes only forward edges.
5. The backend uses **Dijkstra's shortest-path algorithm**, weighted by distance, to find a shortest connected path.

The public planner returns direct recorded alternatives and, when available, a graph-computed path. The graph path is used when the published network connects the selected locations but no direct recorded route is available. If there is no usable connection, the API reports that a route is unavailable rather than deriving one from road maps or building coordinates.

For GPS-origin navigation, the client can project a position onto a nearby graph segment and calculate a path from that position. Navigation recovery uses published geometry and offers a distinct alternative for user confirmation; it never switches routes automatically. Gaps between separated GPS recordings are not rendered or treated as traversable edges, and their distance is not included in route totals.

### GPS tracking and arrival

- **Fix validation:** Navigation rejects invalid coordinates, stale readings, and readings with excessive reported inaccuracy before using them for route calculations.
- **Position filtering:** GPS measurements are smoothed using a constant-velocity Kalman filter. Implausible movement is not accepted unless multiple consistent fixes support the change.
- **Map matching:** Filtered positions are projected onto recorded path segments. Progress follows route geometry and is kept monotonic to reduce regressions caused by GPS noise.
- **Off-route feedback:** The default corridor starts at **30 metres** and widens to account for reported GPS uncertainty. A sustained set of qualifying fixes is required; weak-accuracy readings alone do not declare a user off-route.
- **Arrival feedback:** Arrival is based on proximity to the final segment and remaining route distance, with consecutive confirmations to reduce false arrivals.

These are conservative software thresholds, not guarantees of location accuracy. The client thresholds are centralized in `frontend/src/lib/gpsThresholds.js`; server-side route-recording gap and graph-snap settings are described in [`backend/.env.example`](backend/.env.example).

### Building coordinates and field surveys

When verified building-boundary geometry is available, the client can use point-in-polygon detection. Otherwise, nearest-location results are approximate proximity suggestions. A suggestion does not silently change the selected navigation start.

The field-survey workflow collects multiple GPS samples and rejects readings outside the accepted accuracy range. The survey calculation uses a local metric frame, median-absolute-deviation outlier rejection, and accuracy-weighted averaging. The reported radius describes the observed spread of retained samples; it is not a guaranteed GPS error bound. Two independent sessions more than **8 metres** apart are flagged for a follow-up survey. See [`docs/FIELD_TESTING.md`](docs/FIELD_TESTING.md) for the on-campus validation checklist.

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

The frontend is a Vite-built React single-page application; Leaflet renders maps and recorded path geometry. The Express API validates requests, enforces roles, and performs database operations. PostgreSQL is the system of record. PostGIS supports geography queries and spatial indexes; `pg_trgm` supports indexed text similarity search. Database setup is managed by the repeatable schema migration in `backend/db/schema.sql`.

Important integrity controls include:

- JWT sessions are stored in HTTP-only cookies, with Admin and Super Admin permissions checked by the API.
- Mutating admin operations use optimistic version checks to reject stale edits. Version and audit writes are grouped with the related database changes in transactions.
- Route point batches are idempotent by sequence number, allowing safe retry of a recording upload.
- Public planning reads active locations and published route geometry; draft routes remain in the admin workflow.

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

## Run locally

### Requirements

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

## Configuration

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
| `STORAGE_DRIVER`, `UPLOAD_DIR` | Optional; `local`, `uploads` | Current image storage driver and local upload directory. Local storage is not durable on ephemeral hosts. |
| `SMTP_URL`, `MAIL_FROM`, `FRONTEND_URL` | Optional | Email transport and reset-link settings for password recovery. |

Other supported settings, including upload limits, duplicate-location radius, API port, and rate limits, are listed in [`backend/.env.example`](backend/.env.example). The frontend can be configured with `VITE_API_URL` when it needs to call an API on a different origin; the default local Vite configuration proxies `/api` and `/uploads`.

## Commands and tests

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

Production requires a PostgreSQL database with PostGIS, a strong `JWT_SECRET`, HTTPS, and correctly configured database and frontend origins. Configure SMTP to send password-reset emails. The current image-storage driver uses the local filesystem, which may not persist across host restarts; production deployments should use durable storage. See [`DEPLOYMENT.md`](DEPLOYMENT.md) and [`docs/DEPLOYMENT_RUNBOOK.md`](docs/DEPLOYMENT_RUNBOOK.md) for operational guidance.

For a production deployment, set `DATABASE_URL`, `DATABASE_SSL=true` when required by the database provider, `COOKIE_SECURE=true`, and the correct `CORS_ORIGINS`, `PUBLIC_BASE_URL`, and `FRONTEND_URL`. The Render configuration runs the migration as part of service startup. The migration provisions a Super Admin only when appropriate credentials are supplied and no Super Admin already exists; it does not overwrite existing accounts. Configure durable image storage before relying on uploaded images in production.

## Scope and limitations

- Navigation supports outdoor, building-to-building directions; indoor positioning and room-level navigation are not implemented.
- Seeded location coordinates and route traces are approximate demonstration data. Verify and refine them through on-campus field recording before relying on them for directions.
- GPS performance depends on device hardware, permissions, browser behavior, and the environment.
- Building proximity is approximate unless verified boundary geometry is supplied; current seed data does not include verified building boundaries.
- Offline mode depends on previously synchronized data and previously viewed map tiles. Administrative changes and server-side rerouting require connectivity.
- Accessibility metadata includes route information such as stairs, ramps, and covered sections, but may be unknown or incomplete. An unknown value is not confirmation that a route is accessible, and metadata is not a guarantee of accessibility.
- Images are stored using the local filesystem driver by default. Hosted environments with ephemeral filesystems can lose uploads after restart unless persistent or object storage is configured.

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
